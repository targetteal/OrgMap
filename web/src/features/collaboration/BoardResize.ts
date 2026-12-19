import {
  MAX_BOARD_X,
  MAX_BOARD_Y,
} from "../../../../packages/contracts/board-bounds";
import { resizeBox, handleUnit, type Handle } from "./BoardFreeroTransform";
import { WIDTH, HEIGHT, type Point, type Shape } from "./boardModel";

export function resizeCorner(
  s: Shape,
  corner: Handle,
  start: Point,
  pointer: Point,
  keepAspect: boolean,
) {
  const u = handleUnit(corner);
  const { box } = resizeBox(
    { x: s.x, y: s.y, w: s.width, h: s.height, rotation: 0 },
    corner,
    pointer,
    { x: start.x - s.x - u.x * s.width, y: start.y - s.y - u.y * s.height },
    { keepAspect, minW: 1, minH: 1 },
  );
  const right = s.x + s.width,
    bottom = s.y + s.height;
  const minW = u.x ? 1 : Math.max(1, right - MAX_BOARD_X);
  const minH = u.y ? 1 : Math.max(1, bottom - MAX_BOARD_Y);
  const maxW = Math.min(2400, u.x ? WIDTH - s.x : right);
  const maxH = u.y ? HEIGHT - s.y : bottom;
  const factor = Math.max(
    minW / s.width,
    minH / s.height,
    Math.min(box.w / s.width, maxW / s.width, maxH / s.height),
  );
  const width = Math.min(
    maxW,
    Math.max(minW, keepAspect ? s.width * factor : box.w),
  );
  const height = Math.min(
    maxH,
    Math.max(minH, keepAspect ? s.height * factor : box.h),
  );
  return {
    ...s,
    x: u.x ? s.x : right - width,
    y: u.y ? s.y : bottom - height,
    width,
    height,
  };
}
