"use client";

import {
  Archive,
  ChartColumn,
  CircleCheck,
  CircleX,
  Ellipsis,
  Inbox,
  Info,
  Package,
  Plus,
  TriangleAlert,
} from "lucide-react";
import Image from "next/image";
import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  XAxis,
  YAxis,
} from "recharts";
import {
  ChartFrame,
  ChartLegend,
  ChartLoadingState,
  ChartTooltip,
  chartAxisProps,
  chartGridProps,
} from "@/components/charts";
import { useResolvedChartColors } from "@/components/charts/use-chart-colors";
import {
  Badge,
  Button,
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
  Checkbox,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  FileUpload,
  Input,
  KpiCard,
  Pagination,
  QuantityStepper,
  RadioGroup,
  SearchInput,
  Select,
  Sheet,
  SheetBody,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
  Skeleton,
  SkeletonText,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableEmpty,
  TableHead,
  TableHeader,
  TableRow,
  TableSkeleton,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Toast,
  ToastClose,
  ToastDescription,
  ToastProvider,
  ToastTitle,
  ToastViewport,
  Tooltip,
} from "@/components/ui";
import type { SortDirection } from "@/components/ui";
import type { ToastTone } from "@/components/ui";

const surfaceTokens = [
  ["--bg", "App background"],
  ["--bg-subtle", "Sections, skeleton base"],
  ["--surface", "Cards, sidebar"],
  ["--surface-raised", "Raised cards"],
  ["--surface-sunken", "Inputs, search"],
  ["--ink", "Primary text"],
  ["--ink-muted", "Secondary text"],
  ["--ink-subtle", "Captions"],
  ["--border", "Default border"],
  ["--border-strong", "Table rule"],
] as const;

const sageTokens = [
  "--sage-50",
  "--sage-100",
  "--sage-200",
  "--sage-300",
  "--sage-400",
  "--sage-500",
  "--sage-600",
  "--sage-700",
  "--sage-800",
] as const;

const statusTokens = [
  ["--ochre-600", "Low stock"],
  ["--terracotta-600", "Out of stock"],
  ["--slate-600", "Neutral"],
] as const;

const spacingScale = [
  ["w-1", "4"],
  ["w-2", "8"],
  ["w-3", "12"],
  ["w-4", "16"],
  ["w-5", "20"],
  ["w-6", "24"],
  ["w-8", "32"],
  ["w-10", "40"],
  ["w-12", "48"],
  ["w-16", "64"],
] as const;

const radiusScale = [
  ["rounded-sm", "8"],
  ["rounded-md", "10"],
  ["rounded-lg", "14"],
  ["rounded-xl", "18"],
  ["rounded-full", "999"],
] as const;

const shadowScale = [
  ["shadow-card", "card"],
  ["shadow-neu-sm", "raised sm"],
  ["shadow-neu", "raised"],
  ["shadow-well", "sunken"],
  ["shadow-dialog", "dialog"],
] as const;

const products = [
  { name: "Chibi Enamel Pin", sku: "RC-PIN-001", stock: 24, price: 349, status: "in" },
  { name: "Bunny Tote Bag", sku: "RC-BAG-004", stock: 3, price: 899, status: "low" },
  { name: "Sticker Sheet — Retro Set", sku: "RC-STK-012", stock: 0, price: 149, status: "out" },
  { name: "Mini Art Print", sku: "RC-PRT-007", stock: 12, price: 599, status: "archived" },
] as const;

const statusBadges = [
  { label: "In stock", tone: "sage", icon: CircleCheck },
  { label: "Low stock", tone: "ochre", icon: TriangleAlert },
  { label: "Out of stock", tone: "terracotta", icon: CircleX },
  { label: "Archived", tone: "slate", icon: Archive },
] as const;

const revenueData = [
  { month: "Sep", revenue: 84000, profit: 26000 },
  { month: "Oct", revenue: 121000, profit: 41000 },
  { month: "Nov", revenue: 98000, profit: 33000 },
  { month: "Dec", revenue: 184250, profit: 62000 },
];

const categoryData = [
  { category: "Pins", units: 320 },
  { category: "Bags", units: 180 },
  { category: "Prints", units: 240 },
  { category: "Stickers", units: 410 },
];

function GallerySection({
  id,
  title,
  description,
  children,
}: {
  id: string;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={`${id}-heading`} className="flex min-w-0 flex-col gap-4" id={id}>
      <div className="flex flex-col gap-1">
        <h2 className="text-h2 text-ink" id={`${id}-heading`}>
          {title}
        </h2>
        <p className="text-small text-ink-muted">{description}</p>
      </div>
      {children}
    </section>
  );
}

function Swatch({ token, label }: { token: string; label: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <div
        className="h-12 rounded-md border border-border"
        style={{ backgroundColor: `var(${token})` }}
      />
      <p className="truncate text-helper font-semibold text-ink">{token}</p>
      <p className="text-helper text-ink-muted">{label}</p>
    </div>
  );
}

type ToastState = { id: number; tone: ToastTone; title: string; description: string };

export function DesignSystemGallery() {
  const colors = useResolvedChartColors();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [tab, setTab] = useState("overview");
  const [page, setPage] = useState(2);
  const [pageSize, setPageSize] = useState(25);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [quantity, setQuantity] = useState(2);
  const [priceSort, setPriceSort] = useState<SortDirection>("ascending");
  const [chartReady, setChartReady] = useState(false);
  const [uploaded, setUploaded] = useState<File | null>(null);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setChartReady(true));
    return () => window.cancelAnimationFrame(frame);
  }, []);

  const sortedProducts = useMemo(() => {
    const copy = [...products];
    copy.sort((a, b) => (priceSort === "ascending" ? a.price - b.price : b.price - a.price));
    return copy;
  }, [priceSort]);

  function showToast(tone: ToastTone, title: string, description: string) {
    setToast({ id: Date.now(), tone, title, description });
  }

  return (
    <ToastProvider swipeDirection="right">
      <main
        className="mx-auto flex w-full max-w-[var(--content-max)] min-w-0 flex-col gap-10 px-4 py-8 sm:px-6 sm:py-10 lg:px-8 lg:py-12"
        id="main-content"
      >
        <header className="flex min-w-0 flex-col gap-3 border-b border-border pb-6">
          <p className="text-caption tracking-[0.06em] text-ink-muted uppercase">
            Foundation · visual QA
          </p>
          <h1 className="text-h1 break-words text-ink">Design system</h1>
          <p className="max-w-2xl text-body text-ink-muted">
            Internal gallery for FND-04. It is not linked from app navigation. Every surface here
            uses tokens from <code className="text-small">tokens.css</code>; the brand pink appears
            only inside the logo asset.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="sage" dot>
              Tokens mapped
            </Badge>
            <Badge tone="slate">Hidden route</Badge>
            <Badge tone="ochre">360–1440 px</Badge>
          </div>
        </header>

        <GallerySection
          description="Neutral paper surfaces, earth ink and sage as the working accent. Status colours stay paired with text."
          id="brand"
          title="Brand and colour"
        >
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
            <Card className="p-5">
              <div className="flex items-center gap-3">
                <span className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-sm border border-border bg-surface">
                  <Image
                    alt="Retro Chibi logo"
                    className="size-8 object-cover"
                    height={32}
                    src="/brand/logo.jpeg"
                    width={32}
                  />
                </span>
                <div className="min-w-0">
                  <p className="text-h3 font-bold text-ink">Retro Chibi</p>
                  <p className="text-small text-ink-muted">Logo asset only — never UI chrome.</p>
                </div>
              </div>
            </Card>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {surfaceTokens.map(([token, label]) => (
                <Swatch key={token} label={label} token={token} />
              ))}
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="p-5">
              <h3 className="text-h3 text-ink">Sage scale</h3>
              <div className="mt-3 grid grid-cols-3 gap-3 sm:grid-cols-5">
                {sageTokens.map((token) => (
                  <Swatch key={token} label="Primary" token={token} />
                ))}
              </div>
            </Card>
            <Card className="p-5">
              <h3 className="text-h3 text-ink">Status colours</h3>
              <div className="mt-3 grid grid-cols-3 gap-3">
                {statusTokens.map(([token, label]) => (
                  <Swatch key={token} label={label} token={token} />
                ))}
              </div>
            </Card>
          </div>
        </GallerySection>

        <GallerySection
          description="Manrope with tabular numerals for money and counts. Sentence case throughout."
          id="typography"
          title="Typography"
        >
          <Card className="flex flex-col gap-4 p-5">
            <p className="text-display text-ink">Display 32/40</p>
            <p className="text-h1 text-ink">H1 page title 26/34</p>
            <p className="text-h2 text-ink">H2 section title 20/28</p>
            <p className="text-h3 text-ink">H3 card title 16/24</p>
            <p className="text-body text-ink">
              Body 14/22 — warm, calm, specific copy with a maximum line length of 72 characters.
            </p>
            <p className="text-body-strong text-ink">Body strong 14/22 for table primary cells.</p>
            <p className="text-small text-ink-muted">Small 13/20 for helper text and metadata.</p>
            <p className="text-caption tracking-[0.06em] text-ink-muted uppercase">
              Caption 11/16 · uppercase labels
            </p>
            <p className="text-helper text-ink-muted">Helper 12/16 for field hints and badges.</p>
            <p className="text-metric text-ink tabular-nums">₹1,84,250.00</p>
            <p className="text-metric-sm text-ink tabular-nums">1,204 units</p>
          </Card>
        </GallerySection>

        <GallerySection
          description="4 px spacing rhythm, restrained radii and warm shadows. One elevation level per surface."
          id="scale"
          title="Spacing, radius and elevation"
        >
          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="p-5">
              <h3 className="text-h3 text-ink">Spacing</h3>
              <ul className="mt-3 flex flex-col gap-2">
                {spacingScale.map(([width, label]) => (
                  <li className="flex items-center gap-3" key={label}>
                    <span className="w-8 text-helper text-ink-muted tabular-nums">{label}</span>
                    <span className={`h-2 rounded-full bg-sage-300 ${width}`} />
                  </li>
                ))}
              </ul>
            </Card>

            <Card className="p-5">
              <h3 className="text-h3 text-ink">Radius</h3>
              <div className="mt-3 grid grid-cols-2 gap-3">
                {radiusScale.map(([radius, label]) => (
                  <div className="flex flex-col items-center gap-1" key={label}>
                    <span
                      className={`flex size-12 items-center justify-center border border-border-strong bg-surface-raised text-helper text-ink-muted ${radius}`}
                    >
                      {label}
                    </span>
                    <span className="text-helper text-ink-muted">{label} px</span>
                  </div>
                ))}
              </div>
            </Card>

            <Card className="p-5">
              <h3 className="text-h3 text-ink">Elevation</h3>
              <div className="mt-3 grid grid-cols-2 gap-3">
                {shadowScale.map(([shadow, label]) => (
                  <div className="flex flex-col items-center gap-1" key={label}>
                    <span
                      className={`flex size-12 items-center justify-center rounded-md bg-surface text-helper text-ink-muted ${shadow}`}
                    >
                      {label}
                    </span>
                    <span className="text-helper text-ink-muted">{label}</span>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        </GallerySection>

        <GallerySection
          description="One primary action per view. Raised primary controls sit on paper surfaces; pressed states sink."
          id="buttons"
          title="Buttons"
        >
          <Card className="flex flex-col gap-5 p-5">
            <div className="flex flex-wrap items-center gap-3">
              <Button leadingIcon={<Plus aria-hidden="true" className="size-4" />}>Primary</Button>
              <Button variant="secondary">Secondary</Button>
              <Button variant="ghost">Ghost</Button>
              <Button variant="danger">Void sale</Button>
              <Button variant="link">Inline link</Button>
            </div>

            <div className="flex flex-wrap items-end gap-3">
              <Button size="sm">Small 32</Button>
              <Button size="md">Medium 40</Button>
              <Button size="lg">Large 48</Button>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Button loading>Saving…</Button>
              <Button disabled>Disabled</Button>
              <Button aria-label="Product actions" size="sm" variant="secondary">
                <Ellipsis aria-hidden="true" className="size-[18px]" />
              </Button>
              <Tooltip content="More information">
                <Button aria-label="More information" size="sm" variant="ghost">
                  <Info aria-hidden="true" className="size-[18px]" />
                </Button>
              </Tooltip>
            </div>
          </Card>
        </GallerySection>

        <GallerySection
          description="Recessed fields with programmatic labels. Errors are announced and linked with aria-describedby."
          id="inputs"
          title="Inputs and search"
        >
          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="flex flex-col gap-4 p-5">
              <Input
                hint="Shown on receipts and exports."
                label="Product name"
                placeholder="Chibi enamel pin"
              />
              <Input label="Purchase price" prefix="₹" suffix="INR" defaultValue="349" />
              <Input
                defaultValue="RC-PIN-001"
                error="This SKU is already used by another product. Try a different SKU."
                label="SKU"
              />
              <Input disabled label="Archived SKU" value="RC-PIN-000" />
              <Input label="Internal note" readOnly value="Read-only value" />
            </Card>

            <Card className="flex flex-col gap-4 p-5">
              <SearchInput
                focusShortcut
                label="Search products"
                onChange={setSearch}
                placeholder="Search by name or SKU"
                value={search}
              />
              <SearchInput label="Search sales" loading onChange={setSearch} value="RC-000412" />
              <Select
                hint="Categories come from the catalogue API once that ticket lands."
                items={[
                  { label: "All categories", value: "all" },
                  { label: "Pins", value: "pins" },
                  { label: "Bags", value: "bags" },
                  { label: "Prints", value: "prints" },
                  { label: "Archived", value: "archived", disabled: true },
                ]}
                label="Category"
                onValueChange={setCategory}
                value={category}
              />
              <Select
                error="Choose a payment method before saving."
                items={[
                  { label: "Cash", value: "cash" },
                  { label: "UPI", value: "upi" },
                  { label: "Card", value: "card" },
                ]}
                label="Payment method"
                placeholder="Select a method"
              />
            </Card>
          </div>
        </GallerySection>

        <GallerySection
          description="Checked states use sage-600. The whole label row is clickable and the focus ring sits outside."
          id="selection"
          title="Checkbox, radio and switch"
        >
          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="flex flex-col gap-3 p-5">
              <Checkbox defaultChecked label="Low stock alerts" />
              <Checkbox
                hint="Adds the pinned product to the top of the list."
                label="Pin to dashboard"
              />
              <Checkbox disabled label="Disabled checkbox" />
            </Card>

            <Card className="flex flex-col gap-3 p-5">
              <RadioGroup
                defaultValue="owner"
                label="Role"
                options={[
                  { label: "Owner", value: "owner", hint: "Financials and settings" },
                  { label: "Staff", value: "staff", hint: "Sales and stock only" },
                ]}
              />
            </Card>

            <Card className="flex flex-col gap-3 p-5">
              <Switch defaultChecked hint="Applies to every new sale." label="Round cash totals" />
              <Switch label="Email receipts" />
            </Card>
          </div>
        </GallerySection>

        <GallerySection
          description="KPI cards are raised; content cards stay flat. Deltas include an arrow and sign, and null deltas read “No prior data”."
          id="cards"
          title="Cards and KPI shells"
        >
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard
              context="vs previous 30 days"
              delta={12.4}
              icon={<ChartColumn className="size-4" />}
              label="Revenue"
              value="₹1,84,250.00"
            />
            <KpiCard
              context="vs previous 30 days"
              delta={-3.8}
              icon={<Package className="size-4" />}
              label="Gross profit"
              value="₹62,400.00"
            />
            <KpiCard
              context="vs previous 30 days"
              delta={null}
              icon={<CircleCheck className="size-4" />}
              label="Units sold"
              value="1,204"
              variant="count"
            />
            <KpiCard
              context="vs previous 30 days"
              delta={0}
              icon={<TriangleAlert className="size-4" />}
              label="Low stock"
              value="3"
              variant="count"
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="p-5">
              <CardHeader className="p-0">
                <div className="flex flex-col gap-1">
                  <CardTitle>Recent activity</CardTitle>
                  <CardDescription>Content cards use shadow-1 only.</CardDescription>
                </div>
                <Button size="sm" variant="ghost">
                  View all
                </Button>
              </CardHeader>
              <ul className="mt-4 flex flex-col divide-y divide-border">
                <li className="flex items-center justify-between gap-3 py-2 text-small text-ink">
                  <span>Restocked Chibi Enamel Pin</span>
                  <span className="text-ink-muted">08 Dec, 2:31 PM</span>
                </li>
                <li className="flex items-center justify-between gap-3 py-2 text-small text-ink">
                  <span>Recorded sale RC-000412</span>
                  <span className="text-ink-muted">08 Dec, 1:12 PM</span>
                </li>
              </ul>
            </Card>

            <Card className="p-5">
              <h3 className="text-h3 text-ink">Badges</h3>
              <div className="mt-3 flex flex-wrap gap-2">
                <Badge tone="sage" dot>
                  In stock
                </Badge>
                <Badge tone="ochre" dot>
                  Low stock
                </Badge>
                <Badge tone="terracotta" dot>
                  Out of stock
                </Badge>
                <Badge tone="slate" dot>
                  Archived
                </Badge>
                <Badge tone="sage">Completed</Badge>
                <Badge tone="terracotta">Voided</Badge>
                <Badge tone="sage">Owner</Badge>
                <Badge tone="slate">Staff</Badge>
              </div>
              <ul className="mt-4 flex flex-col gap-2">
                {statusBadges.map(({ label, icon: Icon }) => (
                  <li className="flex items-center gap-2 text-small text-ink-muted" key={label}>
                    <Icon aria-hidden="true" className="size-4" />
                    {label}
                  </li>
                ))}
              </ul>
            </Card>
          </div>
        </GallerySection>

        <GallerySection
          description="Flat table, sticky header, 52 px rows, right-aligned tabular money and an accessible sortable price column."
          id="table"
          title="Data table"
        >
          <Table caption="Sample products with stock status and price">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Product</TableHead>
                <TableHead>SKU</TableHead>
                <TableHead>Stock</TableHead>
                <TableHead
                  numeric
                  onSort={() =>
                    setPriceSort((current) =>
                      current === "ascending" ? "descending" : "ascending",
                    )
                  }
                  sort={priceSort}
                >
                  Price
                </TableHead>
                <TableHead className="w-12" numeric>
                  Actions
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sortedProducts.map((product) => {
                const badge =
                  product.status === "in"
                    ? { tone: "sage" as const, label: "In stock" }
                    : product.status === "low"
                      ? { tone: "ochre" as const, label: "Low stock" }
                      : product.status === "out"
                        ? { tone: "terracotta" as const, label: "Out of stock" }
                        : { tone: "slate" as const, label: "Archived" };

                return (
                  <TableRow key={product.sku}>
                    <TableCell>
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          aria-hidden="true"
                          className="flex size-8 shrink-0 items-center justify-center rounded-sm bg-sage-50 text-sage-600"
                        >
                          <Package className="size-4" />
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-body-strong text-ink">{product.name}</p>
                          <p className="truncate text-helper text-ink-muted">Accessories</p>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="text-small whitespace-nowrap text-ink-muted">
                      {product.sku}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <span className="text-small text-ink tabular-nums">{product.stock}</span>
                        <Badge dot tone={badge.tone}>
                          {badge.label}
                        </Badge>
                      </div>
                    </TableCell>
                    <TableCell numeric>₹{product.price.toLocaleString("en-IN")}.00</TableCell>
                    <TableCell numeric>
                      <DropdownMenu>
                        <Tooltip content={`Actions for ${product.name}`}>
                          <DropdownMenuTrigger asChild>
                            <button
                              aria-label={`Actions for ${product.name}`}
                              className="inline-flex size-9 cursor-pointer items-center justify-center rounded-sm text-ink-muted hover:bg-sage-50 hover:text-ink"
                              type="button"
                            >
                              <Ellipsis aria-hidden="true" className="size-[18px]" />
                            </button>
                          </DropdownMenuTrigger>
                        </Tooltip>
                        <DropdownMenuContent>
                          <DropdownMenuLabel>Product</DropdownMenuLabel>
                          <DropdownMenuItem>View details</DropdownMenuItem>
                          <DropdownMenuItem>Restock</DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem variant="destructive">Archive</DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          <p className="text-helper text-ink-muted">
            Empty rows replace the body while the header stays visible.
          </p>

          <Table caption="Empty products table state">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Product</TableHead>
                <TableHead>Stock</TableHead>
                <TableHead numeric>Price</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableEmpty colSpan={3}>
                <EmptyState
                  description="Try a different search term or clear the filters."
                  icon={Inbox}
                  title="No products match “pin”"
                />
              </TableEmpty>
            </TableBody>
          </Table>
        </GallerySection>

        <GallerySection
          description="Radix tabs with arrow-key navigation and deep-linkable `?tab=` state at the screen level."
          id="tabs"
          title="Tabs"
        >
          <Card className="p-5">
            <Tabs onValueChange={setTab} value={tab}>
              <TabsList aria-label="Product sections">
                <TabsTrigger value="overview">Overview</TabsTrigger>
                <TabsTrigger value="stock">Stock history</TabsTrigger>
                <TabsTrigger value="settings">Settings</TabsTrigger>
              </TabsList>
              <TabsContent value="overview">
                <p className="text-body text-ink-muted">
                  Overview content. Use arrow keys while a tab has focus to move between tabs.
                </p>
              </TabsContent>
              <TabsContent value="stock">
                <p className="text-body text-ink-muted">Stock history content.</p>
              </TabsContent>
              <TabsContent value="settings">
                <p className="text-body text-ink-muted">Settings content.</p>
              </TabsContent>
            </Tabs>
          </Card>
        </GallerySection>

        <GallerySection
          description="Dialogs trap focus, close on Escape and restore focus. Mobile becomes a bottom sheet."
          id="overlays"
          title="Dialog, sheet, dropdown and tooltip"
        >
          <Card className="flex flex-wrap items-center gap-3 p-5">
            <Dialog onOpenChange={setDialogOpen} open={dialogOpen}>
              <DialogTrigger asChild>
                <Button variant="secondary">Open confirm dialog</Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Void sale RC-000412?</DialogTitle>
                  <DialogDescription>
                    Stock will be restored and the sale will be excluded from revenue. This cannot
                    be undone.
                  </DialogDescription>
                </DialogHeader>
                <div className="mt-4">
                  <Input label="Reason" placeholder="Customer changed their mind" />
                </div>
                <DialogFooter>
                  <DialogClose asChild>
                    <Button variant="secondary">Cancel</Button>
                  </DialogClose>
                  <DialogClose asChild>
                    <Button variant="danger">Void sale</Button>
                  </DialogClose>
                </DialogFooter>
              </DialogContent>
            </Dialog>

            <Sheet onOpenChange={setSheetOpen} open={sheetOpen}>
              <SheetTrigger asChild>
                <Button variant="secondary">Open edit sheet</Button>
              </SheetTrigger>
              <SheetContent>
                <SheetHeader>
                  <SheetTitle>Edit product</SheetTitle>
                  <SheetDescription>
                    Sheet content scrolls; footer actions stay pinned.
                  </SheetDescription>
                </SheetHeader>
                <SheetBody className="flex flex-col gap-4">
                  <Input defaultValue="Chibi Enamel Pin" label="Product name" />
                  <Input defaultValue="RC-PIN-001" label="SKU" />
                  <Input defaultValue="349" label="Selling price" prefix="₹" />
                  <Input defaultValue="180" label="Purchase price" prefix="₹" />
                  <Input defaultValue="24" label="Stock on hand" />
                </SheetBody>
                <SheetFooter>
                  <SheetClose asChild>
                    <Button variant="secondary">Cancel</Button>
                  </SheetClose>
                  <Button>Save changes</Button>
                </SheetFooter>
              </SheetContent>
            </Sheet>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  trailingIcon={<Ellipsis aria-hidden="true" className="size-4" />}
                  variant="secondary"
                >
                  Row menu
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                <DropdownMenuLabel>Actions</DropdownMenuLabel>
                <DropdownMenuItem>View details</DropdownMenuItem>
                <DropdownMenuItem>Restock</DropdownMenuItem>
                <DropdownMenuItem disabled>Duplicate (soon)</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive">Archive product</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            <Tooltip content="Only visible on hover or focus">
              <Button size="md" variant="ghost">
                <Info aria-hidden="true" className="size-[18px]" />
                <span className="text-body">Tooltip target</span>
              </Button>
            </Tooltip>
          </Card>
        </GallerySection>

        <GallerySection
          description="Success auto-dismisses after 4 s. Errors persist until dismissed and use an alert region."
          id="toasts"
          title="Toasts"
        >
          <Card className="flex flex-wrap items-center gap-3 p-5">
            <Button
              onClick={() =>
                showToast("success", "Product saved", "Chibi Enamel Pin is up to date.")
              }
              variant="secondary"
            >
              Success toast
            </Button>
            <Button
              onClick={() =>
                showToast(
                  "error",
                  "Not enough stock",
                  "Only 3 units of Chibi Enamel Pin are available.",
                )
              }
              variant="secondary"
            >
              Error toast
            </Button>
            <Button
              onClick={() =>
                showToast("info", "Export ready", "The products CSV has been prepared.")
              }
              variant="secondary"
            >
              Info toast
            </Button>
          </Card>
        </GallerySection>

        <GallerySection
          description="Range, page-size select and compact page numbers. Bounds disable their buttons."
          id="pagination"
          title="Pagination"
        >
          <div className="overflow-hidden rounded-lg border border-border bg-surface">
            <Pagination
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
              page={page}
              pageSize={pageSize}
              total={143}
            />
          </div>
        </GallerySection>

        <GallerySection
          description="Empty is not an error. Skeletons use warm blocks and match final dimensions."
          id="states"
          title="Empty states and skeletons"
        >
          <div className="grid gap-4 lg:grid-cols-3">
            <Card>
              <EmptyState
                action={<Button size="sm">Add your first product</Button>}
                description="Products you add will appear here with stock status and price."
                icon={Package}
                title="No products yet"
              />
            </Card>
            <Card>
              <EmptyState
                description="No low-stock products right now."
                icon={CircleCheck}
                quiet
                title="Everything is stocked"
              />
            </Card>
            <Card className="flex flex-col gap-4 p-5">
              <h3 className="text-h3 text-ink">Skeleton shapes</h3>
              <div className="flex items-center gap-3">
                <Skeleton className="size-10" shape="circle" />
                <SkeletonText className="flex-1" lines={3} />
              </div>
              <Skeleton className="h-24 w-full" />
            </Card>
          </div>

          <Card>
            <TableSkeleton columns={5} rows={4} />
          </Card>
        </GallerySection>

        <GallerySection
          description="Recessed stepper and dashed upload surface. Typing is allowed; focus selects the whole value."
          id="forms"
          title="Quantity stepper and file upload"
        >
          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="p-5">
              <QuantityStepper
                hint="Only 24 units available."
                label="Quantity"
                max={24}
                onChange={setQuantity}
                value={quantity}
              />
              <p className="mt-3 text-small text-ink-muted tabular-nums">Selected: {quantity}</p>
            </Card>

            <Card className="p-5">
              <FileUpload
                label="Product image"
                onChange={setUploaded}
                progress={uploaded ? 100 : undefined}
              />
              <p className="mt-3 text-small text-ink-muted">
                {uploaded ? `Selected: ${uploaded.name}` : "JPG, PNG or WebP · max 1 MB"}
              </p>
            </Card>
          </div>
        </GallerySection>

        <GallerySection
          description="Recharts wrappers with token colours, a text summary and explicit empty/loading states."
          id="charts"
          title="Charts"
        >
          <div className="grid gap-4 xl:grid-cols-2">
            <ChartFrame
              description="Last four months"
              legend={
                <ChartLegend
                  items={[
                    { color: colors.revenue, label: "Revenue" },
                    { color: colors.profit, label: "Gross profit" },
                  ]}
                />
              }
              summary="Revenue rose from ₹84,000 in September to ₹1,84,250 in December; gross profit followed the same trend."
              title="Revenue and gross profit"
            >
              {chartReady ? (
                <div style={{ height: 240 }}>
                  <ResponsiveContainer height="100%" width="100%">
                    <AreaChart data={revenueData} margin={{ left: 0, right: 8, top: 8 }}>
                      <CartesianGrid {...chartGridProps} />
                      <XAxis {...chartAxisProps} dataKey="month" />
                      <YAxis {...chartAxisProps} width={48} />
                      <ChartTooltip />
                      <Area
                        dataKey="revenue"
                        fill={colors.revenue}
                        fillOpacity={0.12}
                        isAnimationActive={false}
                        name="Revenue"
                        stroke={colors.revenue}
                        strokeWidth={2}
                        type="monotone"
                      />
                      <Line
                        dataKey="profit"
                        dot={false}
                        isAnimationActive={false}
                        name="Gross profit"
                        stroke={colors.profit}
                        strokeWidth={2}
                        type="monotone"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <ChartLoadingState height={240} />
              )}
            </ChartFrame>

            <ChartFrame
              description="Units sold this quarter"
              legend={<ChartLegend items={[{ color: colors.units, label: "Units sold" }]} />}
              summary="Sticker sheets were the best seller at 410 units; bags were the lowest at 180."
              title="Units by category"
            >
              {chartReady ? (
                <div style={{ height: 240 }}>
                  <ResponsiveContainer height="100%" width="100%">
                    <BarChart data={categoryData} margin={{ left: 0, right: 8, top: 8 }}>
                      <CartesianGrid {...chartGridProps} />
                      <XAxis {...chartAxisProps} dataKey="category" />
                      <YAxis {...chartAxisProps} width={40} />
                      <ChartTooltip />
                      <Bar
                        dataKey="units"
                        fill={colors.units}
                        isAnimationActive={false}
                        name="Units sold"
                        radius={[4, 4, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <ChartLoadingState height={240} />
              )}
            </ChartFrame>

            <ChartFrame
              description="Demonstrates the loading shell"
              loading
              summary="Chart data is loading."
              title="Loading chart"
            />

            <ChartFrame
              description="Demonstrates the empty shell"
              empty
              emptyMessage="No sales in this period"
              summary="There are no sales to plot for the selected dates."
              title="Empty chart"
            />
          </div>

          <ChartFrame
            description="Line chart variant"
            summary="Revenue trend is shown for four months."
            title="Revenue trend"
          >
            {chartReady ? (
              <div style={{ height: 200 }}>
                <ResponsiveContainer height="100%" width="100%">
                  <LineChart data={revenueData} margin={{ left: 0, right: 8, top: 8 }}>
                    <CartesianGrid {...chartGridProps} />
                    <XAxis {...chartAxisProps} dataKey="month" />
                    <YAxis {...chartAxisProps} width={48} />
                    <ChartTooltip />
                    <Line
                      dataKey="revenue"
                      isAnimationActive={false}
                      name="Revenue"
                      stroke={colors.revenue}
                      strokeWidth={2}
                      type="monotone"
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <ChartLoadingState height={200} />
            )}
          </ChartFrame>
        </GallerySection>

        <GallerySection
          description="Reference intent used while building the primitives."
          id="references"
          title="Reference comparison"
        >
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {[
              ["A — Dashboard", "Card grid rhythm and chart/table hierarchy; no lime accents."],
              [
                "B / E — Inventory tables",
                "Flat rows, filter toolbar, status text, compact pagination.",
              ],
              ["C — Neumorphism", "Soft raised/recessed contrast; no harsh candy shadows."],
              ["D — Grouping", "Product information grouped clearly; no orange brand palette."],
            ].map(([title, note]) => (
              <Card className="p-4" key={title}>
                <p className="text-body-strong text-ink">{title}</p>
                <p className="mt-1 text-small text-ink-muted">{note}</p>
              </Card>
            ))}
          </div>
          <p className="text-small text-ink-muted">
            FND-04 · Design system foundation · hidden QA route
          </p>
        </GallerySection>
      </main>

      {toast ? (
        <Toast
          key={toast.id}
          onOpenChange={(open) => {
            if (!open) {
              setToast(null);
            }
          }}
          open
          tone={toast.tone}
        >
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <ToastTitle>{toast.title}</ToastTitle>
            <ToastDescription>{toast.description}</ToastDescription>
          </div>
          <ToastClose />
        </Toast>
      ) : null}
      <ToastViewport />
    </ToastProvider>
  );
}
