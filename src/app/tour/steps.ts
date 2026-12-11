/**
 * First-run tour content. Keep copy short and plain; the illustration carries most of the
 * message. When a notable feature ships, add it to features.ts and to a step here.
 */
import type { Component } from 'svelte';
import Globe from '@lucide/svelte/icons/globe';
import GalleryHorizontalEnd from '@lucide/svelte/icons/gallery-horizontal-end';
import WifiOff from '@lucide/svelte/icons/wifi-off';
import Heart from '@lucide/svelte/icons/heart';
import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
import AlignCenterVertical from '@lucide/svelte/icons/align-center-vertical';
import BookOpen from '@lucide/svelte/icons/book-open';
import Usb from '@lucide/svelte/icons/usb';
import Bluetooth from '@lucide/svelte/icons/bluetooth';
import Cpu from '@lucide/svelte/icons/cpu';
import Plug from '@lucide/svelte/icons/plug';
import Upload from '@lucide/svelte/icons/upload';
import SquircleDashed from '@lucide/svelte/icons/squircle-dashed';
import Unplug from '@lucide/svelte/icons/unplug';
import ScanSearch from '@lucide/svelte/icons/scan-search';
import FileCode from '@lucide/svelte/icons/file-code';
import Image from '@lucide/svelte/icons/image';
import ScanQrCode from '@lucide/svelte/icons/scan-qr-code';
import PenLine from '@lucide/svelte/icons/pen-line';
import Pipette from '@lucide/svelte/icons/pipette';
import Calculator from '@lucide/svelte/icons/calculator';
import Monitor from '@lucide/svelte/icons/monitor';
import WandSparkles from '@lucide/svelte/icons/wand-sparkles';
import Mountain from '@lucide/svelte/icons/mountain';
import PenTool from '@lucide/svelte/icons/pen-tool';
import MousePointerClick from '@lucide/svelte/icons/mouse-pointer-click';
import Spline from '@lucide/svelte/icons/spline';
import PaintBucket from '@lucide/svelte/icons/paint-bucket';
import Layers from '@lucide/svelte/icons/layers';
import Grid3x3 from '@lucide/svelte/icons/grid-3x3';
import Magnet from '@lucide/svelte/icons/magnet';
import SunMedium from '@lucide/svelte/icons/sun-medium';
import ArrowLeftRight from '@lucide/svelte/icons/arrow-left-right';
import Square from '@lucide/svelte/icons/square';
import Type from '@lucide/svelte/icons/type';
import Languages from '@lucide/svelte/icons/languages';
import Shapes from '@lucide/svelte/icons/shapes';
import SquareDashed from '@lucide/svelte/icons/square-dashed';
import Ruler from '@lucide/svelte/icons/ruler';
import Move from '@lucide/svelte/icons/move';
import Play from '@lucide/svelte/icons/play';
import Timer from '@lucide/svelte/icons/timer';
import Download from '@lucide/svelte/icons/download';
import Scan from '@lucide/svelte/icons/scan';
import Gauge from '@lucide/svelte/icons/gauge';
import OctagonX from '@lucide/svelte/icons/octagon-x';
import Crosshair from '@lucide/svelte/icons/crosshair';
import Ghost from '@lucide/svelte/icons/ghost';
import Terminal from '@lucide/svelte/icons/terminal';
import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';
import Save from '@lucide/svelte/icons/save';
import Package from '@lucide/svelte/icons/package';
import Settings from '@lucide/svelte/icons/settings';
import Printer from '@lucide/svelte/icons/printer';
import Keyboard from '@lucide/svelte/icons/keyboard';
import ShieldCheck from '@lucide/svelte/icons/shield-check';
import ListChecks from '@lucide/svelte/icons/list-checks';
import Siren from '@lucide/svelte/icons/siren';
import Undo2 from '@lucide/svelte/icons/undo-2';
import RotateCw from '@lucide/svelte/icons/rotate-cw';
import Zap from '@lucide/svelte/icons/zap';
import type { FeatureId } from '../features';

export type TourArt =
  | 'welcome'
  | 'connect'
  | 'import'
  | 'layers'
  | 'photos'
  | 'design'
  | 'text-shapes'
  | 'preview'
  | 'run'
  | 'machine'
  | 'files'
  | 'safety'
  | 'pick-machine';

export interface TourPoint {
  icon: Component;
  text: string;
}

export interface TourStep {
  id: string;
  title: string;
  body: string;
  points: TourPoint[];
  art: TourArt;
  features: FeatureId[];
}

export const TOUR_STEPS: TourStep[] = [
  {
    id: 'welcome',
    title: 'Welcome to Laser Forge',
    body: 'Design, preview and run laser jobs right in your browser.',
    art: 'welcome',
    points: [
      { icon: Globe, text: 'Runs in Chrome, Edge, Opera and Brave' },
      { icon: WifiOff, text: 'Installs as an app and works offline' },
      {
        icon: Download,
        text: 'Updates wait for a running job, then disconnect the idle laser',
      },
      { icon: Heart, text: 'Free and open source' },
      { icon: Monitor, text: 'Fits screens down to 800 × 480, like the Raspberry Pi touchscreen' },
    ],
    features: ['browser-app', 'offline-pwa', 'portable-updates', 'open-source', 'small-screens'],
  },
  {
    id: 'connect',
    title: 'Connect in one click',
    body: 'Plug in your laser over USB and pick its port. Practice anytime on the built-in virtual machine.',
    art: 'connect',
    points: [
      { icon: Usb, text: 'GRBL 1.1, grblHAL and FluidNC over Web Serial' },
      { icon: Cpu, text: 'Virtual machine for safe dry runs' },
      { icon: ScanSearch, text: 'Recognises your machine and its bed size' },
      { icon: Plug, text: 'One Connect button: USB or Bluetooth, the laser type is detected' },
      { icon: Plug, text: 'One-click reconnect to known ports' },
      { icon: Usb, text: 'CO₂ lasers too: GRBL over USB, Ruida through a .rd file' },
      { icon: Bluetooth, text: 'LaserPecker engravers over Bluetooth or USB' },
      { icon: Unplug, text: 'Step-by-step help when the laser is missing' },
      { icon: Bluetooth, text: 'Picture guides to switch on Bluetooth in your browser' },
    ],
    features: [
      'web-serial',
      'virtual-machine',
      'grbl-firmwares',
      'machine-detect',
      'connect-help',
      'connect-setup',
      'co2-lasers',
      'laserpecker',
      'auto-connect',
    ],
  },
  {
    id: 'import',
    title: 'Bring your art',
    body: 'Drop files onto the bed or use the Image tool. Projects and G-code open with Open.',
    art: 'import',
    points: [
      { icon: FileCode, text: 'SVG and DXF at their real size' },
      { icon: Image, text: 'PNG, JPEG, WebP, AVIF, BMP and GIF at their DPI size' },
      { icon: MousePointerClick, text: 'Drag and drop anywhere in the app' },
      { icon: ScanQrCode, text: 'Scan a QR code to photograph art with your phone' },
      { icon: PenLine, text: 'Import a drawing to keep just its pen or marker ink' },
    ],
    features: [
      'svg-import',
      'dxf-import',
      'image-import',
      'gcode-sender',
      'drag-drop',
      'phone-scan',
      'ink-only',
    ],
  },
  {
    id: 'layers',
    title: 'Layers drive the laser',
    body: 'Each layer has a mode, speed, power and passes. Drag layers to set the run order.',
    art: 'layers',
    points: [
      { icon: Spline, text: 'Line for cuts and scores, with kerf offset' },
      { icon: PaintBucket, text: 'Fill engraves areas at any angle, with cross-hatch' },
      { icon: Layers, text: 'Each SVG or DXF color lands on its own layer' },
      { icon: MousePointerClick, text: 'Objects sit under their layer; drag them to another' },
      { icon: BookOpen, text: 'Material presets for engraving and cutting, by laser' },
      { icon: Grid3x3, text: 'Material test grids burn a square per speed and power, labelled' },
    ],
    features: ['layers', 'layer-objects', 'material-presets', 'material-test', 'line-mode', 'fill-mode'],
  },
  {
    id: 'photos',
    title: 'Photos that engrave well',
    body: 'Seven modes turn photos into crisp dots, with a live preview on the bed.',
    art: 'photos',
    points: [
      { icon: Grid3x3, text: 'Floyd–Steinberg, Atkinson, Jarvis, Stucki, Bayer, threshold, grayscale' },
      { icon: SunMedium, text: 'Brightness, contrast, gamma and invert' },
      { icon: ArrowLeftRight, text: 'Rotate images freely; bidirectional scanning with overscan' },
      { icon: WandSparkles, text: 'Trace logos and photos into clean vectors to cut or engrave' },
      { icon: Pipette, text: 'Separate colors onto their own layers, or erase a background' },
      { icon: Mountain, text: 'Depth maps carve photos and logos in 3D relief, with a lit preview' },
      { icon: GalleryHorizontalEnd, text: 'Split a photo by depth into stacked sheets for a shadow box' },
      { icon: PenTool, text: 'Tag a photo as a reference and trace it by hand, node by node' },
    ],
    features: [
      'image-mode',
      'dithering',
      'image-adjustments',
      'image-trace',
      'color-separation',
      'depth-maps',
      'shadow-box',
      'reference-images',
      'hand-tracing',
      'rotated-images',
    ],
  },
  {
    id: 'text-shapes',
    title: 'Text and shapes',
    body: 'Set text in any Google Font, your installed fonts or your own files, and draw from a library of parametric shapes.',
    art: 'text-shapes',
    points: [
      { icon: Type, text: 'Every Google Font, with live previews by category' },
      { icon: Upload, text: 'Upload TTF, OTF or WOFF files, or use installed fonts' },
      { icon: Languages, text: 'Bangla, Devanagari, Arabic and more, shaped as they should be' },
      { icon: Shapes, text: 'Stars, gears, arrows, hearts and 20 more, all adjustable' },
      {
        icon: Spline,
        text: 'Bend text with arc, curve or warp effects, or follow a live guide',
      },
      { icon: SquircleDashed, text: 'Outline a selection at any offset, for key rings and stickers' },
      { icon: Type, text: 'Weld letters into one cut, or convert text to editable paths' },
    ],
    features: [
      'text-tool',
      'google-fonts',
      'local-fonts',
      'complex-scripts',
      'shape-library',
      'outline-tool',
      'text-to-paths',
      'text-on-path',
      'arc-text',
      'text-effects',
    ],
  },
  {
    id: 'design',
    title: 'Arrange with precision',
    body: 'Draw shapes, then move, scale and rotate by hand or by number.',
    art: 'design',
    points: [
      { icon: Spline, text: 'Draw and edit paths; simplify nodes, skip lines (D) or invert skips (Shift+D)' },
      {
        icon: MousePointerClick,
        text: 'Right-click for clipboard actions and Union, Subtract, Intersect or XOR',
      },
      { icon: AlignCenterVertical, text: 'Align, distribute and create rectangular or circular arrays' },
      { icon: Layers, text: 'Group with Ctrl+G; double-click a group to edit inside it' },
      { icon: Grid3x3, text: 'Smart Arrange and Auto Nest pack parts onto your material' },
      { icon: Square, text: 'Rectangle and ellipse tools' },
      { icon: Ruler, text: 'Measure any distance on the bed' },
      { icon: Magnet, text: 'Snap to other objects, or to a grid you size (G); Alt moves freely' },
      { icon: Move, text: 'X, Y, W, H, angle and scale (×2) with a 9-point anchor. Drag a label to scrub.' },
      { icon: Ruler, text: 'Work in millimetres or inches, set in Preferences' },
      { icon: Undo2, text: 'Undo and redo for every change' },
      { icon: TriangleAlert, text: 'Art past the work area is flagged, and moves back in one click' },
    ],
    features: [
      'shape-tools',
      'node-editor',
      'canvas-context-menu',
      'boolean-operations',
      'path-simplification',
      'layout-tools',
      'measure-tool',
      'transform-fields',
      'label-scrubbing',
      'undo-redo',
      'bed-fit',
      'smart-guides',
      'snap-to-grid',
      'groups',
      'arrange-nesting',
      'imperial-units',
    ],
  },
  {
    id: 'preview',
    title: 'See the job before it burns',
    body: 'Preview draws every move. Play it or scrub through it line by line, or all layers at once.',
    art: 'preview',
    points: [
      { icon: Play, text: 'Burns shaded by power, travel dashed' },
      { icon: Timer, text: 'Time estimate with burn and travel distance' },
      { icon: Download, text: 'Export G-code from the toolbar or the Menu' },
      { icon: Calculator, text: 'Price a product: pieces per sheet, cost, retail price and profit' },
    ],
    features: ['toolpath-preview', 'time-estimate', 'gcode-export', 'pricing-calculator'],
  },
  {
    id: 'run',
    title: 'Frame, start, stop',
    body: 'Trace the outline first, then start the job. Stop stays on screen the whole time.',
    art: 'run',
    points: [
      { icon: Scan, text: 'Frame once or on a loop, laser off or at 1% to line things up' },
      { icon: SquareDashed, text: 'Frame all or just the selection, as a box or a snug outline' },
      { icon: Gauge, text: 'Pause, resume, and live speed and power overrides' },
      { icon: OctagonX, text: 'Esc stops the job instantly' },
      { icon: Ghost, text: 'A faint ghost shows where a job from a user or current origin burns' },
      { icon: Layers, text: 'The layer being burned lights up in the Layers panel' },
    ],
    features: [
      'framing',
      'frame-loop',
      'frame-selection',
      'frame-outline',
      'job-control',
      'job-ghost',
      'burning-layer',
      'overrides',
      'stop-esc',
    ],
  },
  {
    id: 'machine',
    title: 'Full machine control',
    body: 'Jog, home and set origins. The console shows every line sent and received.',
    art: 'machine',
    points: [
      { icon: Crosshair, text: 'Jog pad with 0.1 to 50 mm steps and Home; Set origin under Job origin' },
      {
        icon: Terminal,
        text: 'Console shows every line to and from the laser, with history and log download',
      },
      { icon: SlidersHorizontal, text: 'View, edit and back up $$ settings' },
      { icon: RotateCw, text: 'Rotary and slide setups switch the work area and mode' },
      { icon: Zap, text: 'Two-laser machines: each layer picks its laser' },
    ],
    features: ['jog-home', 'console', 'console-panel', 'device-settings', 'rotary', 'laser-sources'],
  },
  {
    id: 'files',
    title: 'Your work, kept safe',
    body: 'Projects save in the browser as you work. Save to disk whenever you like.',
    art: 'files',
    points: [
      { icon: Save, text: 'Autosave and recent projects' },
      { icon: Package, text: '.olaser project files carry their images' },
      { icon: Settings, text: 'Machine profiles as .json files to share' },
      { icon: Printer, text: 'Print a 1:1 paper template' },
      { icon: Keyboard, text: 'Familiar shortcuts. Press ? for the list.' },
    ],
    features: ['autosave', 'project-files', 'machine-profiles', 'print-template', 'keyboard-shortcuts'],
  },
  {
    id: 'safety',
    title: 'Safe by default',
    body: 'The laser fires only when you start a job.',
    art: 'safety',
    points: [
      { icon: ShieldCheck, text: 'Laser off while jogging and framing' },
      { icon: ListChecks, text: 'A visual pre-flight check before every job' },
      { icon: Siren, text: 'Alarms explained with what to do next' },
    ],
    features: ['safety-checklist', 'preflight', 'alarm-help'],
  },
  {
    id: 'pick-machine',
    title: 'Pick your machine',
    body: 'Over 50 GRBL lasers built in, from Ortur, Sculpfun, Atomstack, Two Trees and more. Edit it anytime.',
    art: 'pick-machine',
    points: [],
    features: ['machine-presets'],
  },
];
