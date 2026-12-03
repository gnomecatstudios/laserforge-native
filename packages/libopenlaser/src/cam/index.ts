/** Public CAM API for the UI and workers. */
export { compileJob, jobStats } from './compile';
export { areaWarning } from './checks';
export { jobBounds, objectBounds } from './objects';
export { anchorPoint, originOffset } from './origin';
export { DEFAULT_GCODE_OPTIONS, emitGcode, MAX_LINE_LENGTH } from './gcode/emit';
export { DEFAULT_ESTIMATE_LIMITS, estimateSeconds } from './gcode/estimate';
export { DEFAULT_FILL_SETTINGS } from './vector/fill';
export type * from './types';
export { DEFAULT_IMAGE_SETTINGS, ditherPreview } from './raster';
export {
  encodeJob,
  ENCODERS,
  type EncodedJob,
  type EncoderId,
  type EncoderOptions,
  type EncoderPayload,
  type JobEncoder,
} from './encoders';
export * from './laserpecker';
export * from './raster/color-key';
export { DEFAULT_INK_OPTIONS, extractInk, type InkOptions } from './raster/ink';
export { maskRaster } from './raster/mask';
export {
  DEFAULT_DEPTH_SETTINGS,
  DEPTH_OUTPUT_PIXELS,
  DEPTH_PRESETS,
  DEPTH_PREVIEW_PIXELS,
  depthGrid,
  depthInput,
  depthMap,
  depthMapFrom,
  depthMapRgba,
  depthPreset,
  normalizeDepthSettings,
  shadeRelief,
  type DepthInput,
  type DepthMap,
  type DepthMethod,
  type DepthPreset,
  type DepthPresetId,
  type DepthProfile,
  type DepthSettings,
  type DepthSize,
  type DepthSubject,
  type ReliefOptions,
} from './raster/depth';
