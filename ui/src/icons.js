// cloudephones-v2 contours use the same size, stroke and accessibility defaults as Lucide.
import { createLucideIcon } from 'lucide-react'
export {
  CalendarDays,
  Globe2,
  Wifi,
  WifiOff,
  ArrowUpRight,
  AudioLines,
  CircleAlert,
  Copy,
  CornerDownLeft,
  Delete,
  ExternalLink,
  Eye,
  EyeOff,
  Image,
  Info,
  KeyRound,
  LoaderCircle,
  MonitorOff,
  PowerOff,
  Shield,
  TriangleAlert,
  CircleIcon,
} from 'lucide-react'

const contour = (name, d, props) => createLucideIcon(name, [['path', { d, key: 'line', ...props }]])
export const Smartphone = contour(
  'Smartphone',
  'M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Zm3 16.5h2'
)
export const Sun = contour(
  'Sun',
  'M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0ZM12 2v2m0 16v2M2 12h2m16 0h2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42m0-14.14-1.42 1.42M6.35 17.65l-1.42 1.42'
)
export const Moon = contour('Moon', 'M20.7 14.1A9 9 0 0 1 9.9 3.3a9 9 0 1 0 10.8 10.8Z')
export const Settings = contour(
  'Settings',
  'M10.2 2h3.6l.65 2.18 2.85 1.65 2.2-.5 1.8 3.16-1.54 1.69v3.64l1.54 1.69-1.8 3.16-2.2-.5-2.85 1.65L13.8 22h-3.6l-.65-2.18-2.85-1.65-2.2.5-1.8-3.16 1.54-1.69v-3.64L2.7 8.49l1.8-3.16 2.2.5 2.85-1.65ZM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0Z'
)
export const Plus = contour('Plus', 'M12 4v16M4 12h16')
export const X = contour('X', 'M6 6l12 12M6 18 18 6')
export const Check = contour('Check', 'm4 12 5 5L20 6')
export const ChevronLeft = contour('ChevronLeft', 'm14.5 5-7 7 7 7')
export const ChevronRight = contour('ChevronRight', 'm9.5 5 7 7-7 7')
export const ChevronDown = contour('ChevronDown', 'm6 9 6 6 6-6')
export const Cpu = contour(
  'Cpu',
  'M7 5h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM9 9h6v6H9zM9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3M19 9h3m-3 6h3'
)
export const MemoryStick = contour(
  'MemoryStick',
  'M3.3 5.5h17.4A1.3 1.3 0 0 1 22 6.8V15a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V6.8a1.3 1.3 0 0 1 1.3-1.3ZM5 16v2.5M8.5 16v2.5M12 16v2.5m3.5-2.5v2.5M19 16v2.5M6 9v3m4-3v3m4-3v3m4-3v3'
)
export const HardDrive = contour(
  'HardDrive',
  'M2.5 13.5h19m-19 0 3.1-8a2 2 0 0 1 1.9-1.3h9a2 2 0 0 1 1.9 1.3l3.1 8m-19 0v4.3a2 2 0 0 0 2 2h15a2 2 0 0 0 2-2v-4.3M6 16.7h.1m3.6 0h.1'
)
export const Search = contour('Search', 'M18 10.5A7.5 7.5 0 1 1 3 10.5a7.5 7.5 0 0 1 15 0Zm-2.2 5.3L21 21')
export const SlidersHorizontal = contour(
  'SlidersHorizontal',
  'M3 7h3m5 0h10M3 17h10m5 0h3M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Zm7 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z'
)
export const LayoutGrid = contour(
  'LayoutGrid',
  'M4.5 3.5h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1v-5a1 1 0 0 1 1-1Zm10 0h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1v-5a1 1 0 0 1 1-1Zm-10 10h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1v-5a1 1 0 0 1 1-1Zm10 0h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1v-5a1 1 0 0 1 1-1Z'
)
export const List = contour('List', 'M3.5 5.5h.2M3.5 12h.2m-.2 6.5h.2M8 5.5h13M8 12h13M8 18.5h13')
export const Expand = contour('Expand', 'M14 4h6v6m0-6-6.7 6.7M10 20H4v-6m0 6 6.7-6.7')
export const Power = contour('Power', 'M12 2v9m5.1-6.4a9 9 0 1 1-10.2 0')
export const PanelTop = contour(
  'PanelTop',
  'M4 3.5h16a1.5 1.5 0 0 1 1.5 1.5v10a1.5 1.5 0 0 1-1.5 1.5H4A1.5 1.5 0 0 1 2.5 15V5A1.5 1.5 0 0 1 4 3.5Zm4 17h8m-4-4v4'
)
export const Trash2 = contour(
  'Trash2',
  'M3 6h18M9 6V3h6v3m4 0-.9 13.3a1.8 1.8 0 0 1-1.8 1.7H7.7a1.8 1.8 0 0 1-1.8-1.7L5 6m5 4v7m4-7v7'
)
export const Back = contour('Back', 'M17.5 3.5 4.5 12l13 8.5Z')
export const Home = contour('Home', 'M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z')
export const Recent = contour(
  'Recent',
  'M6 4h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z'
)
export const Keyboard = contour(
  'Keyboard',
  'M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Zm2 4h.1m3.8 0h.1m3.8 0h.1m3.9 0h.1M6 12h.1m3.8 0h.1m3.8 0h.1m3.9 0h.1M9 15h6'
)
export const Link = contour(
  'Link',
  'M9 15l6-6M8 9l-3.5 3.5a5 5 0 0 0 7 7L15 16M9 8l3.5-3.5a5 5 0 0 1 7 7L16 15'
)
export const Package = contour('Package', 'M12 2 3 7v10l9 5 9-5V7ZM3 7l9 5 9-5m-9 5v10M7.5 4.5l9 5')
export const Grip = contour(
  'Grip',
  'M5 5h.1m6.9 0h.1m6.9 0h.1M5 12h.1m6.9 0h.1m6.9 0h.1M5 19h.1m6.9 0h.1m6.9 0h.1',
  { strokeWidth: 3.3 }
)
export const RefreshCw = contour(
  'RefreshCw',
  'M3 11a9 9 0 0 1 16-5l2 3m0-6v6h-6m6 4a9 9 0 0 1-16 5l-2-3m0 6v-6h6'
)
export const Ellipsis = createLucideIcon(
  'Ellipsis',
  [5, 12, 19].map((cx) => [
    'circle',
    { cx, cy: 12, r: 1.7, fill: 'currentColor', stroke: 'none', key: String(cx) },
  ])
)
export const ChevronUpIcon = contour('ChevronUp', 'm6 15 6-6 6 6')
export {
  RefreshCw as RefreshCcw,
  Check as CheckIcon,
  X as XIcon,
  ChevronDown as ChevronDownIcon,
  ChevronRight as ChevronRightIcon,
}
