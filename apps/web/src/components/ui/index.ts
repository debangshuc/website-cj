/**
 * Design-system primitives. This barrel intentionally exports UI building
 * blocks only — no business types, data fetchers or app-shell components.
 */

export { Badge, type BadgeProps, type BadgeTone } from "./badge";
export { Button, type ButtonProps, type ButtonSize, type ButtonVariant } from "./button";
export {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardSection,
  CardTitle,
  type CardSectionProps,
} from "./card";
export { Checkbox, type CheckboxProps } from "./checkbox";
export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  type DialogContentProps,
} from "./dialog";
export {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  type DropdownMenuItemProps,
} from "./dropdown-menu";
export { EmptyState, type EmptyStateProps } from "./empty-state";
export { FileUpload, type FileUploadProps } from "./file-upload";
export { Input, type InputProps } from "./input";
export { KpiCard, type KpiCardProps } from "./kpi-card";
export { Pagination, type PaginationProps } from "./pagination";
export { QuantityStepper, type QuantityStepperProps } from "./quantity-stepper";
export { RadioGroup, type RadioGroupProps, type RadioOption } from "./radio-group";
export { SearchInput, type SearchInputProps } from "./search-input";
export { Select, type SelectItem, type SelectProps } from "./select";
export {
  Sheet,
  SheetBody,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
  type SheetContentProps,
} from "./sheet";
export {
  Skeleton,
  SkeletonText,
  TableSkeleton,
  type SkeletonProps,
  type SkeletonTextProps,
  type TableSkeletonProps,
} from "./skeleton";
export { Switch, type SwitchProps } from "./switch";
export {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableEmpty,
  TableHead,
  TableHeader,
  TableRow,
  type SortDirection,
  type TableCellProps,
  type TableHeadProps,
  type TableProps,
  type TableRowProps,
} from "./table";
export {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  type TabsListProps,
  type TabsTriggerProps,
} from "./tabs";
export {
  Toast,
  ToastAction,
  ToastClose,
  ToastDescription,
  ToastProvider,
  ToastTitle,
  ToastViewport,
  type ToastProps,
  type ToastTone,
} from "./toast";
export { Tooltip, type TooltipProps } from "./tooltip";
