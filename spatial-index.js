// 2D Bounding Volume Hierarchy (BVH) Spatial Index for LoRaHiveSim (v1.4.0)
// Provides fast O(log N + k) viewport, annulus, and ray-segment obstacle queries.
(function (root, factory) {
  const SpatialIndex = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = SpatialIndex;
  } else if (root) {
    root.SpatialIndex = SpatialIndex;
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const LEAF_SIZE = 8;

  function bboxIntersects(a, b) {
    return !(a.maxX < b.minX || b.maxX < a.minX ||
             a.maxY < b.minY || b.maxY < a.minY);
  }

  function bboxIntersectsAnnulus(b, cx, cy, rMinSq, rMaxSq, checkInner) {
    const nearX = cx < b.minX ? b.minX - cx : (cx > b.maxX ? cx - b.maxX : 0);
    const nearY = cy < b.minY ? b.minY - cy : (cy > b.maxY ? cy - b.maxY : 0);
    if (nearX * nearX + nearY * nearY > rMaxSq) return false;

    if (checkInner) {
      const dx0 = Math.abs(cx - b.minX);
      const dx1 = Math.abs(cx - b.maxX);
      const dy0 = Math.abs(cy - b.minY);
      const dy1 = Math.abs(cy - b.maxY);
      const farX = dx0 > dx1 ? dx0 : dx1;
      const farY = dy0 > dy1 ? dy0 : dy1;
      if (farX * farX + farY * farY < rMinSq) return false;
    }
    return true;
  }

  function segmentIntersectsBbox(ox, oy, ux, uy, len, b) {
    let tMin = -1e-9;
    let tMax = len + 1e-9;

    if (Math.abs(ux) < 1e-12) {
      if (ox < b.minX || ox > b.maxX) return false;
    } else {
      const invX = 1 / ux;
      let tx1 = (b.minX - ox) * invX;
      let tx2 = (b.maxX - ox) * invX;
      if (tx1 > tx2) { const tmp = tx1; tx1 = tx2; tx2 = tmp; }
      if (tx1 > tMin) tMin = tx1;
      if (tx2 < tMax) tMax = tx2;
      if (tMin > tMax) return false;
    }

    if (Math.abs(uy) < 1e-12) {
      if (oy < b.minY || oy > b.maxY) return false;
    } else {
      const invY = 1 / uy;
      let ty1 = (b.minY - oy) * invY;
      let ty2 = (b.maxY - oy) * invY;
      if (ty1 > ty2) { const tmp = ty1; ty1 = ty2; ty2 = tmp; }
      if (ty1 > tMin) tMin = ty1;
      if (ty2 < tMax) tMax = ty2;
      if (tMin > tMax) return false;
    }

    return tMax >= tMin;
  }

  function partitionByMedian(arr, start, end, mid, useX) {
    let lo = start;
    let hi = end - 1;
    while (lo < hi) {
      const midIdx = (lo + hi) >> 1;
      // Median-of-three pivot selection
      const vLo = useX ? (arr[lo].bbox.minX + arr[lo].bbox.maxX) : (arr[lo].bbox.minY + arr[lo].bbox.maxY);
      const vMid = useX ? (arr[midIdx].bbox.minX + arr[midIdx].bbox.maxX) : (arr[midIdx].bbox.minY + arr[midIdx].bbox.maxY);
      const vHi = useX ? (arr[hi].bbox.minX + arr[hi].bbox.maxX) : (arr[hi].bbox.minY + arr[hi].bbox.maxY);
      let pivotIdx = midIdx;
      if ((vLo <= vMid && vMid <= vHi) || (vHi <= vMid && vMid <= vLo)) pivotIdx = midIdx;
      else if ((vMid <= vLo && vLo <= vHi) || (vHi <= vLo && vLo <= vMid)) pivotIdx = lo;
      else pivotIdx = hi;

      const pivotObj = arr[pivotIdx];
      const pivotVal = useX
        ? (pivotObj.bbox.minX + pivotObj.bbox.maxX)
        : (pivotObj.bbox.minY + pivotObj.bbox.maxY);

      arr[pivotIdx] = arr[hi];
      arr[hi] = pivotObj;

      let store = lo;
      for (let i = lo; i < hi; i++) {
        const val = useX
          ? (arr[i].bbox.minX + arr[i].bbox.maxX)
          : (arr[i].bbox.minY + arr[i].bbox.maxY);
        if (val < pivotVal) {
          const tmp = arr[store];
          arr[store] = arr[i];
          arr[i] = tmp;
          store++;
        }
      }
      arr[hi] = arr[store];
      arr[store] = pivotObj;

      if (store === mid) break;
      if (store < mid) lo = store + 1;
      else hi = store - 1;
    }
  }

  class SpatialIndex {
    constructor() {
      this.objects = [];
      this.root = null;
      this.dirty = true;
    }

    add(obj) {
      if (!obj) return;
      obj.bbox = this.calculateBbox(obj);
      this.objects.push(obj);
      this.dirty = true;
    }

    remove(obj) {
      const index = this.objects.indexOf(obj);
      if (index >= 0) {
        this.objects.splice(index, 1);
        this.dirty = true;
      }
    }

    clear() {
      this.objects = [];
      this.root = null;
      this.dirty = false;
    }

    calculateBbox(obj) {
      if (obj.type === 'polygon') {
        if (!obj.points || obj.points.length === 0) {
          return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
        }
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (let i = 0; i < obj.points.length; i++) {
          const p = obj.points[i];
          if (p.x < minX) minX = p.x;
          if (p.y < minY) minY = p.y;
          if (p.x > maxX) maxX = p.x;
          if (p.y > maxY) maxY = p.y;
        }
        return { minX, minY, maxX, maxY };
      }
      if (typeof obj.radius === 'number') {
        return {
          minX: obj.x - obj.radius,
          minY: obj.y - obj.radius,
          maxX: obj.x + obj.radius,
          maxY: obj.y + obj.radius
        };
      }
      const padding = 20;
      return {
        minX: obj.x - padding,
        minY: obj.y - padding,
        maxX: obj.x + padding,
        maxY: obj.y + padding
      };
    }

    build() {
      const n = this.objects.length;
      if (n === 0) {
        this.root = null;
        this.dirty = false;
        return;
      }
      const items = new Array(n);
      for (let i = 0; i < n; i++) {
        const obj = this.objects[i];
        if (!obj.bbox) obj.bbox = this.calculateBbox(obj);
        items[i] = obj;
      }
      this.root = this._buildNode(items, 0, n);
      this.dirty = false;
    }

    _buildNode(items, start, end) {
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      let cMinX = Infinity, cMinY = Infinity, cMaxX = -Infinity, cMaxY = -Infinity;

      for (let i = start; i < end; i++) {
        const b = items[i].bbox;
        if (b.minX < minX) minX = b.minX;
        if (b.minY < minY) minY = b.minY;
        if (b.maxX > maxX) maxX = b.maxX;
        if (b.maxY > maxY) maxY = b.maxY;

        const cx = (b.minX + b.maxX) * 0.5;
        const cy = (b.minY + b.maxY) * 0.5;
        if (cx < cMinX) cMinX = cx;
        if (cy < cMinY) cMinY = cy;
        if (cx > cMaxX) cMaxX = cx;
        if (cy > cMaxY) cMaxY = cy;
      }

      const bbox = { minX, minY, maxX, maxY };
      const count = end - start;
      const spanX = cMaxX - cMinX;
      const spanY = cMaxY - cMinY;

      if (count <= LEAF_SIZE || (spanX < 1e-9 && spanY < 1e-9)) {
        return { bbox, items: items.slice(start, end), left: null, right: null };
      }

      const useX = spanX >= spanY;
      const mid = (start + end) >> 1;
      partitionByMedian(items, start, end, mid, useX);

      return {
        bbox,
        items: null,
        left: this._buildNode(items, start, mid),
        right: this._buildNode(items, mid, end)
      };
    }

    _ensureBuilt() {
      if (this.dirty) this.build();
    }

    query(viewport) {
      this._ensureBuilt();
      if (!this.root) return [];

      const out = [];
      const stack = [this.root];
      while (stack.length > 0) {
        const node = stack.pop();
        if (!bboxIntersects(node.bbox, viewport)) continue;
        if (node.items) {
          for (let i = 0; i < node.items.length; i++) {
            const obj = node.items[i];
            if (bboxIntersects(obj.bbox, viewport)) {
              out.push(obj);
            }
          }
        } else {
          if (node.left) stack.push(node.left);
          if (node.right) stack.push(node.right);
        }
      }
      return out;
    }

    queryAnnulus(cx, cy, rMin, rMax) {
      if (rMax < 0 || rMax < rMin) return [];
      this._ensureBuilt();
      if (!this.root) return [];

      const rMinEff = Math.max(0, rMin - 1e-6);
      const rMaxEff = rMax + 1e-6;
      const rMinSq = rMinEff * rMinEff;
      const rMaxSq = rMaxEff * rMaxEff;
      const checkInner = rMinEff > 0;

      const out = [];
      const stack = [this.root];
      while (stack.length > 0) {
        const node = stack.pop();
        if (!bboxIntersectsAnnulus(node.bbox, cx, cy, rMinSq, rMaxSq, checkInner)) continue;
        if (node.items) {
          for (let i = 0; i < node.items.length; i++) {
            const obj = node.items[i];
            if (bboxIntersectsAnnulus(obj.bbox, cx, cy, rMinSq, rMaxSq, checkInner)) {
              out.push(obj);
            }
          }
        } else {
          if (node.left) stack.push(node.left);
          if (node.right) stack.push(node.right);
        }
      }
      return out;
    }

    querySegment(x0, y0, x1, y1) {
      this._ensureBuilt();
      if (!this.root) return [];

      const dx = x1 - x0;
      const dy = y1 - y0;
      const len = Math.hypot(dx, dy);
      if (len < 1e-12) {
        return this.query({ minX: x0, minY: y0, maxX: x0, maxY: y0 });
      }
      const ux = dx / len;
      const uy = dy / len;

      const out = [];
      const stack = [this.root];
      while (stack.length > 0) {
        const node = stack.pop();
        if (!segmentIntersectsBbox(x0, y0, ux, uy, len, node.bbox)) continue;
        if (node.items) {
          for (let i = 0; i < node.items.length; i++) {
            const obj = node.items[i];
            if (segmentIntersectsBbox(x0, y0, ux, uy, len, obj.bbox)) {
              out.push(obj);
            }
          }
        } else {
          if (node.left) stack.push(node.left);
          if (node.right) stack.push(node.right);
        }
      }
      return out;
    }

    intersects(a, b) {
      return bboxIntersects(a, b);
    }

    getAll() {
      return this.objects;
    }

    updateBbox(obj) {
      if (!obj) return;
      obj.bbox = this.calculateBbox(obj);
      this.dirty = true;
    }

    getStats() {
      return {
        count: this.objects.length,
        dirty: this.dirty
      };
    }
  }

  return SpatialIndex;
}));