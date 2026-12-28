// ============================================================
// CENTRAL CONFIG — the ONE file to edit for menu structure,
// form fields, department→process lists, and standard targets.
// ============================================================

// ---- Department → Process lists (drives the dependent dropdown) ----
export const PROCESS_MAP = {
  Sewing: [
    'Collar Attach', 'Collar Join', 'Sleeve Attach', 'Sleeve Join',
    'Side Seam', 'Bottom Hem', 'Button Attach', 'Buttonhole',
    'Overlock', 'Placket', 'Yoke Join', 'Label Attach',
  ],
  Cutting: [
    'Main Fabric Cutting', 'Fusing Cutting', 'Pocketing Cutting',
    'Lining Cutting', 'Rib Cutting',
  ],
  Finishing: [
    'Thread Cutting', 'Ironing', 'Tagging', 'Poly Bagging',
    'Folding', 'Measurement Check', 'Buttoning Check',
  ],
  Iron: ['Ironing', 'Steam Press', 'Folding'],
};

// ---- Standard target per entry, per process (pcs). Used to
// auto-calculate Target/Due on production forms so nobody has
// to type a target by hand. Tune these to your real SMV data. ----
export const PROCESS_TARGETS = {
  'Collar Attach': 10, 'Collar Join': 12, 'Sleeve Attach': 12, 'Sleeve Join': 12,
  'Side Seam': 15, 'Bottom Hem': 18, 'Button Attach': 20, 'Buttonhole': 20,
  'Overlock': 16, 'Placket': 12, 'Yoke Join': 14, 'Label Attach': 25,
  'Main Fabric Cutting': 800, 'Fusing Cutting': 700, 'Pocketing Cutting': 700,
  'Lining Cutting': 600, 'Rib Cutting': 600,
  'Thread Cutting': 30, 'Ironing': 22, 'Tagging': 28, 'Poly Bagging': 26,
  'Folding': 24, 'Measurement Check': 20, 'Buttoning Check': 20,
  'Steam Press': 20,
};
export const DEFAULT_TARGET = 20;

// ---- Cutting-specific reasons for a shortfall (dropdown) ----
export const SHORTFALL_REASONS = [
  'Machine breakdown', 'Fabric shortage', 'Power outage',
  'Left floor briefly', 'Line setup / style change', 'Other',
];

// ---- Sample color list with color codes, for washing screens ----
export const COLOR_LIST = [
  { name: 'Black', code: '8181' },
  { name: 'Navy', code: '4023' },
  { name: 'White', code: '0001' },
  { name: 'Grey Melange', code: '6612' },
  { name: 'Maroon', code: '3390' },
];

export const menu = [
  {
    key: 'production',
    label: 'Sewing Department',
    icon: '🧵',
    accent: '#f59e0b',
    items: [
      {
        key: 'daily-production',
        label: 'Daily Production',
        icon: '📋',
        variant: 'daily-production-tabs',
        userCanAdd: false,
        downloadable: true,
        autoTarget: true,
        // The screen itself is the dedicated DailyProductionModule (a three-section
        // Excel-template form + summary table). This field list survives as the
        // recorded row shape: the first five keys are what every existing screen
        // (Production Report, Line Status, the Dashboard's Target vs Actual widget)
        // reads, and the rest are additive. `quantity` is kept, and is mirrored
        // from the day's good output
        // on save, so nothing that already reads a daily-production row breaks.
        fields: [
          { name: 'date', label: 'Production Date', type: 'date' },
          { name: 'employee', label: 'Line / Employee', type: 'employee-select' },
          { name: 'style', label: 'Style', type: 'style-select' },
          { name: 'department', label: 'Department', type: 'department-select' },
          { name: 'process', label: 'Operation / Process', type: 'process-select', dependsOn: 'department' },
          { name: 'quantity', label: 'Quantity', type: 'number' },
          { name: 'buyer', label: 'Buyer', type: 'buyer-select' },
          { name: 'order_no', label: 'Style No', type: 'order-select' },
          { name: 'item', label: 'Product / Item', type: 'text' },
          { name: 'color', label: 'Color', type: 'color-select' },
          { name: 'size_range', label: 'Size Range', type: 'text' },
          { name: 'po_qty', label: 'PO Qty', type: 'number' },
          { name: 'floor', label: 'Floor', type: 'floor-select' },
          { name: 'line_no', label: 'Line No', type: 'text' },
          { name: 'shift', label: 'Shift', type: 'shift-select' },
          { name: 'supervisor', label: 'Supervisor', type: 'employee-select' },
          { name: 'working_hours', label: 'Working Hours', type: 'number' },
          { name: 'manpower', label: 'Manpower', type: 'number' },
          { name: 'daily_target', label: 'Daily Target', type: 'number' },
        ],
      },
      {
        key: 'worker-production',
        label: 'Worker Production',
        icon: '👥',
        variant: 'table',
        userCanAdd: false,
        downloadable: true,
        fields: [
          { name: 'employee', label: 'Employee Name', type: 'employee-select' },
          { name: 'line', label: 'Line', type: 'text' },
          { name: 'date', label: 'Date', type: 'date' },
          { name: 'output', label: 'Output Qty', type: 'number' },
        ],
      },
      {
        // The Sewing Department's door into the Quality Management module. It used
        // to open the old four-column QC table (`variant: 'quality-control'`), which
        // is why the drawer and the module showed two different screens for the same
        // subject. The variant is now the module's own, so this entry, the Quality
        // Control group and /erp/quality all open ONE screen.
        key: 'quality-control',
        label: 'Quality Control',
        icon: '🔍',
        variant: 'quality-management',
        userCanAdd: false,
        downloadable: true,
        fields: [
          { name: 'date', label: 'Date', type: 'date' },
          { name: 'line', label: 'Line', type: 'text' },
          { name: 'process', label: 'Process (where defect found)', type: 'process-select-all' },
          { name: 'checked', label: 'Checked Qty', type: 'number' },
          { name: 'defect_qty', label: 'Defect Qty', type: 'number' },
        ],
      },
      {
        key: 'line-production',
        label: 'Line Production',
        icon: '🏭',
        // A day-by-day list of every line's output, with Edit / Delete per row. The
        // rows come from the monthly `line-output-YYYY-MM` collections; a line no
        // supervisor submitted a total for is filled in automatically from the day's
        // employee entries, so the table is never empty while the floor recorded work.
        variant: 'line-production',
        userCanAdd: false,
        downloadable: true,
      },
      {
        key: 'production-report',
        label: 'Production Report',
        icon: '📈',
        variant: 'production-report',
        source: 'daily-production',
        downloadable: true,
      },
    ],
  },

  {
    key: 'cutting',
    label: 'Cutting Department',
    icon: '✂️',
    accent: '#22d3ee',
    items: [
      {
        key: 'cutting-plan',
        label: 'Cutting Management',
        icon: '🗂️',
        variant: 'cutting-management',
        userCanAdd: false,
        downloadable: false,
        children: [
          {
            key: 'cutting-daily-entry',
            label: 'Cutting Daily Entry',
            icon: '✂️',
            variant: 'cutting-tabs',
            initialTab: 'entry',
            sidebarHidden: true,
          },
          {
            key: 'cutting-daily-report',
            label: 'Daily Production Report',
            icon: '📄',
            variant: 'cutting-tabs',
            initialTab: 'report',
            sidebarHidden: true,
          },
          {
            key: 'tomorrow-cutting-plan',
            label: "Tomorrow's Cutting Plan",
            icon: '🗓️',
            variant: 'cutting-tabs',
            initialTab: 'tomorrow',
            sidebarHidden: true,
          },
        ],
      },
      {
        key: 'fabric-material',
        label: 'Fabric / Material',
        icon: '🧶',
        variant: 'table',
        userCanAdd: true,
        downloadable: true,
        // Balance Qty is never typed: it is Received − Issued, computed on every
        // render and on export, so the stock figure can never disagree with the
        // two quantities it is made of. See `computeRow` in DataModule.jsx.
        balanceCalc: { received: 'received_qty', issued: 'issued_qty' },
        fields: [
          { name: 'fabric', label: 'Fabric Name', type: 'text' },
          { name: 'lot_no', label: 'Lot No', type: 'text' },
          { name: 'received_qty', label: 'Received Qty', type: 'number' },
          { name: 'issued_qty', label: 'Issued Qty', type: 'number' },
        ],
      },
    ],
  },

  {
    key: 'attendance',
    label: 'Attendance',
    icon: '🧑‍🤝‍🧑',
    accent: '#a78bfa',
    // ONE sidebar entry. The page itself carries a horizontal tab bar (Daily Attendance,
    // Present / Absent, Late, Leave, Monthly Attendance Export) — see pages/AttendanceTabs.jsx.
    // The sub-items below are kept as route definitions so an old bookmark to
    // /attendance/<key> still resolves; `sidebarHidden` keeps them out of the drawer, so the
    // user expands no group to switch tabs. Attendance Report is no longer here at all: it
    // moved to the Reports section.
    items: [
      {
        key: 'daily-attendance',
        label: 'Daily Attendance',
        icon: '📅',
        variant: 'attendance-tabs',
        userCanAdd: false,
        downloadable: true,
        fields: [
          { name: 'employee', label: 'Employee Name', type: 'employee-select' },
          { name: 'department', label: 'Department', type: 'department-select' },
          { name: 'in_time', label: 'In Time', type: 'time' },
        ],
      },
      {
        key: 'present-absent',
        label: 'Present / Absent',
        icon: '✅',
        variant: 'present-absent',
        source: 'daily-attendance',
        downloadable: false,
        sidebarHidden: true,
      },
      // The "Monthly Metrics" entry that used to sit here has been removed: the monthly
      // metrics are already rendered inside the Present / Absent view above, so a second
      // sidebar link only duplicated the same screen.
      {
        key: 'late',
        label: 'Late',
        icon: '⏰',
        variant: 'table',
        userCanAdd: false,
        downloadable: true,
        sidebarHidden: true,
        fields: [
          { name: 'name', label: 'Name', type: 'text' },
          { name: 'scheduled_time', label: 'Scheduled Time', type: 'text' },
          { name: 'actual_time', label: 'Actual Time', type: 'text' },
          { name: 'minutes_late', label: 'Minutes Late', type: 'number' },
        ],
      },
      {
        key: 'attendance-leave',
        label: 'Leave',
        icon: '🗓️',
        variant: 'table',
        // Leave rows are derived from the Smart Attendance collection, so there is no
        // manual entry form on this page.
        userCanAdd: false,
        downloadable: true,
        sidebarHidden: true,
        fields: [
          { name: 'employee', label: 'Employee Name', type: 'employee-select' },
          { name: 'leave_type', label: 'Leave Type', type: 'select', options: ['Sick', 'Casual', 'Earned', 'Emergency'] },
          { name: 'from_date', label: 'From', type: 'date' },
          { name: 'to_date', label: 'To', type: 'date' },
          { name: 'comment', label: 'Comment', type: 'textarea' },
        ],
      },
      // Attendance Report is NOT here any more — it lives under Reports, below.
      {
        // The Excel register lives in its own page (pages/AttendanceExport.jsx), so it
        // carries a dedicated variant instead of the generic table renderer. Its key must
        // stay in step with the `/attendance/${key}` route that App.jsx generates.
        key: 'monthly-export',
        label: 'Monthly Attendance Export',
        icon: '📈',
        variant: 'attendance-export',
        downloadable: false,
        sidebarHidden: true,
      },
    ],
  },

  {
    key: 'finishing',
    label: 'Finishing Department',
    icon: '🧷',
    accent: '#fb7185',
    items: [
      {
        key: 'finishing-plan',
        label: 'Finishing Plan',
        icon: '📐',
        variant: 'finishing-plan',
        downloadable: false,
      },
      {
        key: 'finishing-production',
        label: 'Finishing Production',
        icon: '🪡',
        variant: 'finishing-production',
        userCanAdd: true,
        downloadable: true,
        fields: [
          { name: 'date', label: 'Date', type: 'date' },
          { name: 'style', label: 'Style', type: 'style-select' },
          { name: 'order_no', label: 'Order No', type: 'text', computed: true },
          { name: 'po_no', label: 'PO Number', type: 'text', computed: true },
          { name: 'buyer', label: 'Buyer', type: 'text', computed: true },
          { name: 'color', label: 'Color', type: 'text', computed: true },
          { name: 'po_qty', label: 'PO Qty', type: 'number', computed: true },
          { name: 'floor', label: 'Floor', type: 'text' },
          { name: 'line', label: 'Line', type: 'text' },
          { name: 'table', label: 'Table', type: 'text' },
          { name: 'trimmed_qty', label: 'Trimmed / Checked Qty', type: 'number' },
          { name: 'ironed_qty', label: 'Ironed / Pressed Qty', type: 'number' },
          { name: 'packed_qty', label: 'Packed / Final Qty', type: 'number' },
          { name: 'alter_qty', label: 'Alter Qty', type: 'number' },
          { name: 'reject_qty', label: 'Reject Qty', type: 'number' },
          { name: 'manpower', label: 'Manpower', type: 'number' },
          { name: 'hours', label: 'Hours', type: 'number' },
          { name: 'remarks', label: 'Remarks', type: 'textarea' },
        ],
      },
      {
        key: 'quality-check',
        label: 'Quality Check',
        icon: '🔎',
        variant: 'table',
        userCanAdd: true,
        downloadable: true,
        // The target is NOT typed: it is resolved from the master order and the
        // style's process sheet (see config/qualityCheckLink.js), so the check
        // and the production screens can never disagree on the target.
        linkedTarget: true,
        diffCalc: { target: 'target', actual: 'checked' },
        fields: [
          { name: 'date', label: 'Date', type: 'date' },
          { name: 'style', label: 'Style', type: 'style-select' },
          { name: 'process', label: 'Process', type: 'style-process-select', dependsOn: 'style' },
          { name: 'hour_slot', label: 'Hour Slot', type: 'text' },
          { name: 'target', label: 'Target (pcs/hr)', type: 'number', computed: true },
          { name: 'checked', label: 'Checked Qty', type: 'number' },
          { name: 'altered', label: 'Altered Qty', type: 'number' },
          { name: 'final', label: 'Final Qty', type: 'number' },
          { name: 'faulty', label: 'Faulty Qty', type: 'number' },
        ],
      },
      {
        key: 'finishing-report',
        label: 'Finishing Report',
        icon: '📄',
        variant: 'finishing-report',
        source: 'finishing-production',
        downloadable: true,
      },
    ],
  },

  {
    key: 'washing',
    label: 'Washing Plan',
    icon: '🫧',
    accent: '#2dd4bf',
    items: [
      {
        key: 'washing-plan',
        label: 'Washing Plan',
        icon: '🗒️',
        variant: 'washing-plan-tabs',
        userCanAdd: false,
        downloadable: true,
        fields: [
          { name: 'order_no', label: 'Style No', type: 'order-select' },
          { name: 'date', label: 'Date', type: 'date' },
          { name: 'qty_sent', label: 'Quantity (pcs)', type: 'number' },
        ],
      },
      {
        key: 'send-to-washing',
        label: 'Send to Washing',
        icon: '📤',
        variant: 'washing-plan-tabs',
        sidebarHidden: true,
        userCanAdd: false,
        downloadable: true,
        fields: [
          { name: 'order_no', label: 'Style No', type: 'order-select' },
          { name: 'date', label: 'Date', type: 'date' },
          { name: 'qty_sent', label: 'Quantity (pcs)', type: 'number' },
        ],
      },
      {
        key: 'received-from-washing',
        label: 'Received from Washing',
        icon: '📥',
        variant: 'washing-plan-tabs',
        sidebarHidden: true,
        userCanAdd: false,
        downloadable: true,
        fields: [
          { name: 'date', label: 'Date', type: 'date' },
          { name: 'qty_received', label: 'Qty Received', type: 'number' },
        ],
      },
      {
        key: 'washing-status',
        label: 'Washing Status',
        icon: '🚦',
        variant: 'washing-plan-tabs',
        sidebarHidden: true,
        userCanAdd: false,
        downloadable: true,
        fields: [],
      },
      {
        key: 'washing-report',
        label: 'Washing Report',
        icon: '📄',
        variant: 'washing-plan-tabs',
        sidebarHidden: true,
        downloadable: true,
        fields: [],
      },
    ],
  },

  {
    key: 'delivery',
    label: 'Delivery',
    icon: '🚚',
    accent: '#a3e635',
    items: [
      {
        key: 'delivery-plan',
        label: 'Delivery Plan',
        icon: '🗺️',
        variant: 'table',
        userCanAdd: false,
        downloadable: true,
        fields: [
          { name: 'style', label: 'Style', type: 'style-select' },
          { name: 'qty', label: 'Qty', type: 'number' },
          { name: 'ship_date', label: 'Delivery Due Date', type: 'date' },
          { name: 'urgency', label: 'Urgency', type: 'select', options: ['Normal', 'Urgent', 'Critical'] },
        ],
      },
      {
        key: 'ready-for-delivery',
        label: 'Ready for Delivery',
        icon: '📦',
        variant: 'table',
        userCanAdd: false,
        downloadable: true,
        fields: [
          { name: 'style', label: 'Style', type: 'style-select' },
          { name: 'qty', label: 'Qty', type: 'number' },
          { name: 'date_ready', label: 'Date Ready', type: 'date' },
        ],
      },
      {
        key: 'delivered',
        label: 'Delivered',
        icon: '✅',
        variant: 'table',
        userCanAdd: false,
        downloadable: true,
        fields: [
          { name: 'style', label: 'Style', type: 'style-select' },
          { name: 'qty', label: 'Qty', type: 'number' },
          { name: 'delivery_date', label: 'Delivery Date', type: 'date' },
          { name: 'carrier', label: 'Carrier', type: 'text' },
        ],
      },
      {
        key: 'pending-delivery',
        label: 'Pending Delivery',
        icon: '⏳',
        variant: 'table',
        userCanAdd: false,
        downloadable: true,
        fields: [
          { name: 'style', label: 'Style', type: 'style-select' },
          { name: 'qty', label: 'Qty', type: 'number' },
          { name: 'status', label: 'Status', type: 'select', options: ['In Process', 'Delivered', 'Pending'] },
        ],
      },
      {
        key: 'delivery-report',
        label: 'Delivery Report',
        icon: '📄',
        variant: 'report',
        source: 'delivered',
        downloadable: true,
      },
    ],
  },

  // ============================================================
  // PRODUCTION PLANNING & CONTROL — five sections that appear directly
  // in the main sidebar, alongside Sewing, Cutting, Attendance and the
  // rest. They are plain categories in this array, so the existing
  // Sidebar and the router pick them up with no special casing: a
  // category here is one expandable group in the drawer and one route
  // per item in App.jsx.
  // ============================================================
  // ============================================================
  // ORDER MANAGEMENT — ONE sidebar entry, three tabs on the page.
  //
  // This used to be a category with three items (Order List, Order Input,
  // Process Sheet Upload), which the drawer rendered as an accordion: reaching
  // the order form meant opening the drawer, expanding Order Management and
  // clicking again. The three were views of one task, not three destinations, so
  // they are now a tab bar inside the page — see pages/OrderManagementTabs.jsx.
  //
  // There is exactly one item here, so the drawer shows a plain button that goes
  // straight to the tabbed screen. The tab keys are deliberately NOT declared as
  // menu items: a second list would have to be kept in step by hand, and the
  // router generates a route per item (see navigableTargets) which would put the
  // old standalone URLs back.
  // ============================================================
  {
    key: 'orders',
    label: 'Order Management',
    icon: '📑',
    accent: '#f59e0b',
    items: [
      {
        key: 'order-management',
        label: 'Order Management',
        icon: '📑',
        // Renders the tabbed screen: Order List / Order Input / Process Sheet
        // Upload. See the variant branch in DataModule.jsx.
        variant: 'order-management-tabs',
        userCanAdd: false,
        downloadable: false,
      },
    ],
  },

  {
    key: 'tna',
    label: 'TNA Management',
    icon: '🗓️',
    accent: '#fb923c',
    items: [
      {
        key: 'tna-calendar',
        label: 'TNA Calendar',
        icon: '📅',
        variant: 'tna-calendar',
        userCanAdd: true,
        downloadable: true,
      },
      {
        key: 'tna-tasks',
        label: 'Action Tasks',
        icon: '✅',
        variant: 'table',
        userCanAdd: true,
        downloadable: true,
        fields: [
          { name: 'stage', label: 'Stage / Milestone', type: 'text' },
          { name: 'order_no', label: 'Order No', type: 'text' },
          { name: 'responsible', label: 'Responsible', type: 'text' },
          { name: 'planned_date', label: 'Planned Date', type: 'date' },
          { name: 'actual_date', label: 'Actual Date', type: 'date' },
          { name: 'status', label: 'Status', type: 'select', options: ['Pending', 'In Progress', 'Completed', 'Delayed'] },
        ],
      },
    ],
  },

  // ============================================================
  // MANPOWER MANAGEMENT — ONE sidebar entry, two tabs on the page.
  //
  // This used to be a category with two items (Line Deployment, Absenteeism),
  // which the drawer rendered as an accordion: reaching either screen meant
  // opening the drawer, expanding Manpower Management and clicking again. They are
  // views of one subject, not two destinations, so they are now a horizontal tab
  // bar inside the page — see pages/ManpowerManagementTabs.jsx.
  //
  // There is exactly one item here, so the drawer shows a plain button that goes
  // straight to the tabbed screen. The tab keys are deliberately NOT declared as
  // menu items: the router generates a route per item (see navigableTargets) which
  // would put the old standalone sub-menu URLs back.
  // ============================================================
  {
    key: 'manpower',
    label: 'Manpower Management',
    icon: '🧑‍🏭',
    accent: '#f472b6',
    items: [
      {
        key: 'manpower-management',
        label: 'Manpower Management',
        icon: '🧑‍🏭',
        // Renders the tabbed screen: Line Deployment / Absenteeism. See the
        // variant branch in DataModule.jsx.
        variant: 'manpower-management-tabs',
        userCanAdd: false,
        downloadable: false,
      },
    ],
  },

  {
    // ONE sidebar entry. "Operator Output" and "Efficiency %" used to be two
    // sub-items here, which made the same screen reachable by two doors and meant
    // the two halves could never be read side by side. They are now a segmented
    // switch bar INSIDE the page (see pages/erp/production/OperatorPerformance),
    // so the drawer lists one clean destination.
    //
    // The single item keeps BOTH the old keys' field definitions out of the
    // picture deliberately: nothing reads them any more, and leaving them would
    // invite a second screen to be built from them.
    key: 'operator',
    label: 'Operator Performance',
    icon: '👷',
    accent: '#a855f7',
    items: [
      {
        key: 'operator-performance',
        label: 'Operator Performance',
        icon: '👷',
        // Routed to the ERP OperatorPerformance screen (with its in-page tabs),
        // not the generic table renderer.
        variant: 'operator-performance',
        userCanAdd: false,
        downloadable: false,
      },
    ],
  },

  {
    key: 'quality-control',
    label: 'Quality Control',
    icon: '🔍',
    accent: '#22d3ee',
    items: [
      {
        key: 'qc-check',
        label: 'QC Check',
        icon: '🧪',
        variant: 'quality-management',
        userCanAdd: true,
        downloadable: true,
        fields: [
          { name: 'date', label: 'Date', type: 'date' },
          { name: 'line', label: 'Line', type: 'text' },
          { name: 'process', label: 'Process Checked', type: 'process-select-all' },
          { name: 'checked', label: 'Checked Qty', type: 'number' },
          { name: 'passed', label: 'Passed Qty', type: 'number' },
          { name: 'defect_qty', label: 'Defect Qty', type: 'number' },
        ],
      },
      {
        key: 'defect-tracking',
        label: 'Defect Tracking',
        icon: '🐞',
        variant: 'quality-management',
        sidebarHidden: true,
        userCanAdd: true,
        downloadable: true,
        fields: [
          { name: 'date', label: 'Date', type: 'date' },
          { name: 'line', label: 'Line', type: 'text' },
          { name: 'process', label: 'Process (where defect found)', type: 'process-select-all' },
          { name: 'checked', label: 'Checked Qty', type: 'number' },
          { name: 'defect_qty', label: 'Defect Qty', type: 'number' },
        ],
      },
    ],
  },

  {
    key: 'leave',
    label: 'Leave',
    icon: '🕘',
    accent: '#38bdf8',
    items: [
      {
        key: 'leave-requests',
        label: 'Leave Requests',
        icon: '🗓️',
        variant: 'table',
        userCanAdd: true,
        downloadable: true,
        fields: [
          { name: 'employee', label: 'Employee Name', type: 'employee-select' },
          { name: 'leave_type', label: 'Leave Type', type: 'select', options: ['Sick', 'Casual', 'Earned', 'Emergency'] },
          { name: 'from_date', label: 'From', type: 'date' },
          { name: 'to_date', label: 'To', type: 'date' },
          { name: 'status', label: 'Status', type: 'select', options: ['Pending', 'Approved', 'Rejected'] },
          { name: 'comment', label: 'Comment', type: 'textarea' },
        ],
      },
    ],
  },

  // ============================================================
  // LINE INPUT & WIP — ONE main-level sidebar entry, three tabs on the page.
  //
  // It sits directly in the drawer (below Leave) and opens the SAME tabbed
  // screen the ERP group used to link to: Line Input Entry, WIP & Balance and
  // Input vs Output. That is why the ERP group no longer lists it
  // (`hideInSidebar` in config/erpMenu.js) — one destination, one door.
  //
  // There is exactly one item here, so the drawer renders it as a plain button
  // that goes straight to the screen. The tab keys are deliberately NOT declared
  // as menu items, for the same reason as Order Management: the router builds a
  // route per item, which would put the old standalone sub-menu URLs back.
  // ============================================================
  {
    key: 'line-input',
    label: 'Line Input & WIP',
    icon: '🧺',
    accent: '#22c55e',
    items: [
      {
        key: 'line-input-wip',
        label: 'Line Input & WIP',
        icon: '🧺',
        // Renders the tabbed screen: Line Input Entry / WIP & Balance /
        // Input vs Output. See the variant branch in DataModule.jsx.
        variant: 'line-input-wip-tabs',
        userCanAdd: false,
        downloadable: false,
      },
    ],
  },

  // ============================================================
  // INVENTORY & STOCK — ONE main-level sidebar entry.
  //
  // It sits directly in the drawer (below Line Input & WIP) and opens the SAME
  // inventory screen the ERP group used to link to. That is why the ERP group no
  // longer lists it (`hideInSidebar` in config/erpMenu.js) — one destination, one door.
  //
  // There is exactly one item here, so the drawer renders it as a plain button that
  // goes straight to the screen. The item carries no `fields`, so it is never
  // rendered as a generic table — DataModule hands it to the inventory screen.
  // ============================================================
  {
    key: 'inventory',
    label: 'Inventory & Stock',
    icon: '🏬',
    accent: '#2dd4bf',
    items: [
      {
        key: 'inventory-stock',
        label: 'Inventory & Stock',
        icon: '🏬',
        // Live stock balance, minimum-stock alerts and the movement ledger.
        // See the variant branch in DataModule.jsx.
        variant: 'inventory-stock',
        userCanAdd: false,
        downloadable: false,
      },
    ],
  },

  // ============================================================
  // REPORTS — one drawer entry holding the report screens.
  //
  // It sits directly in the drawer (below Inventory & Stock) and opens the
  // report hub the ERP group used to link to. That is why the ERP group no
  // longer lists it (`hideInSidebar` in config/erpMenu.js) — one destination,
  // one door.
  //
  // Two items, so the drawer draws it as a group: the hub, and the Attendance
  // Report, which was moved here from the Attendance sub-menu because it is a
  // REPORT. Neither carries `fields`, so neither is rendered as a generic table.
  // ============================================================
  {
    key: 'reports',
    label: 'Reports',
    icon: '📄',
    accent: '#60a5fa',
    items: [
      {
        key: 'report-hub',
        label: 'Reports',
        icon: '📄',
        // Production, quality, order and stock reports with CSV export.
        // See the variant branch in DataModule.jsx.
        variant: 'report-hub',
        userCanAdd: false,
        downloadable: false,
      },
      {
        // Moved here from the Attendance sub-menu: the attendance report is a REPORT, and it
        // belongs with the other reports rather than as a sixth tab on the attendance screen.
        // `variant: 'report'` is unchanged, so the screen itself is the same one as before.
        // It has its own Reports route and its own branch in DataModule.
        key: 'attendance-report',
        label: 'Attendance Report',
        icon: '📊',
        variant: 'report',
        source: 'daily-attendance',
        downloadable: true,
      },
      {
        // THE DAILY PRODUCTION & QUALITY EMAIL REPORT.
        //
        // One screen that reads every module (Cutting, Orders, Line Output,
        // Quality, Finishing, Packing), shows the day as a management summary,
        // and emails it — now, or automatically at a set time each day.
        key: 'daily-production-report',
        label: 'Daily Production & Quality Report',
        icon: '📧',
        variant: 'daily-report-mailer',
        userCanAdd: false,
        downloadable: false,
      },
      {
        // The Quality module's ten reports. They used to be a tab inside the
        // Quality Control screen; they are a REPORT, so they live with the other
        // reports. `variant: 'quality-reports'` opens the same Quality Control
        // screen on its reports view (see DataModule.jsx), so there is one
        // implementation and no second copy of the report list.
        key: 'quality-reports',
        label: 'Quality Reports',
        icon: '🔎',
        variant: 'quality-reports',
        userCanAdd: false,
        downloadable: false,
      },
    ],
  },

  // ============================================================
  // ALERT CENTER — ONE main-level sidebar entry.
  //
  // It sits directly in the drawer (below Reports) and opens the SAME alert
  // screen the ERP group used to link to. That is why the ERP group no longer
  // lists it (`hideInSidebar` in config/erpMenu.js) — one destination, one door.
  //
  // There is exactly one item here, so the drawer renders it as a plain button
  // that goes straight to the screen. The item carries no `fields`, so it is
  // never rendered as a generic table — DataModule hands it to the alert screen.
  // ============================================================
  {
    key: 'alerts',
    label: 'Alert Center',
    icon: '🔔',
    accent: '#f43f5e',
    items: [
      {
        key: 'alert-center',
        label: 'Alert Center',
        icon: '🔔',
        // Automated business-rule alerts. See the variant branch in
        // DataModule.jsx.
        variant: 'alert-center',
        userCanAdd: false,
        downloadable: false,
      },
    ],
  },

  // ============================================================
  // AUDIT LOG — the LAST entry in the main menu.
  //
  // It used to live under the "ROBIUL GARMENTS ERP" group in the drawer. That
  // group (and every row inside it) has been removed, so the audit trail is now
  // a main-level entry like the others: one item, rendered as a plain button
  // that opens the Audit Log screen. The ERP route (/erp/audit) and its
  // permission check are unchanged — see the `audit-log` branch in DataModule.
  // ============================================================
  {
    key: 'audit-log',
    label: 'Audit Log',
    icon: '🗂️',
    accent: '#a78bfa',
    items: [
      {
        key: 'audit-log',
        label: 'Audit Log',
        icon: '🗂️',
        // Renders the audit trail: every change, with actor and before/after.
        variant: 'audit-log',
        userCanAdd: false,
        downloadable: false,
      },
    ],
  },
];

export const salaryConfig = {
  key: 'salary',
  label: 'Salary',
  icon: '💰',
  accent: '#e879f9',
  fields: [
    { name: 'name', label: 'Employee Name', type: 'employee-select' },
    { name: 'department', label: 'Department', type: 'department-select' },
    { name: 'base_salary', label: 'Base Salary', type: 'number' },
    { name: 'bonus', label: 'Bonus', type: 'number' },
    { name: 'status', label: 'Status', type: 'select', options: ['Processing', 'Paid'] },
  ],
};

export const payrollConfig = {
  key: 'payroll',
  label: 'Payroll Worksheet',
  icon: '🧾',
};

export const attendanceSheetConfig = {
  key: 'attendance-sheet',
  label: 'Smart Attendance',
  icon: '📅',
};

export const attendanceExportConfig = {
  key: 'attendance-export',
  label: 'Monthly Attendance Export',
  icon: '📊',
};

export function findModuleItem(catKey, itemKey) {
  const cat = menu.find((c) => c.key === catKey);
  if (!cat) return null;
  const item = cat.items.find((i) => i.key === itemKey);
  if (!item) return null;
  return { category: cat, item };
}

// The single place a module URL is spelled out. The sidebar builds its click targets with
// it and App.jsx builds its routes with it, so the two can never drift apart — a mismatch
// there meant a sub-button navigated to a path no route matched and the catch-all bounced
// the visitor back to the Dashboard.
export function modulePath(catKey, itemKey) {
  return `/${catKey}/${itemKey}`;
}

/**
 * The URL of a nested sub-item, built from the same keys App.jsx generates the
 * nested route with. Kept beside `modulePath` for the same reason: the sidebar's
 * click target and the router's path are spelled out in one place, so a nested
 * button can never navigate to a URL no route matches.
 */
export function childModulePath(catKey, parentKey, childKey) {
  return `/${catKey}/${parentKey}/${childKey}`;
}

/**
 * Every navigable target in the menu, flattened, as data.
 *
 * The router (App.jsx) and this file are the only two places that need to know
 * the full path set, so it is derived here once rather than walked inline in the
 * route table. A nested child is an entry of its own, carrying the parent it sits
 * under, which is what lets the router pass `parentItem` to the page.
 *
 * `isParent` marks a top-level item that also has children: the sidebar renders
 * it as a disclosure control, but it keeps its own route so an existing bookmark
 * to the parent path still resolves.
 */
export function navigableTargets() {
  const targets = [];
  (Array.isArray(menu) ? menu : []).forEach((cat) => {
    if (!cat?.key || !Array.isArray(cat.items)) return;
    cat.items.forEach((item) => {
      if (!item?.key) return;
      const children = Array.isArray(item.children) ? item.children.filter((c) => c?.key) : [];
      targets.push({
        path: modulePath(cat.key, item.key),
        category: cat,
        item,
        parentItem: null,
        isParent: children.length > 0,
        depth: 0,
      });
      children.forEach((child) => {
        targets.push({
          path: childModulePath(cat.key, item.key, child.key),
          category: cat,
          item: child,
          parentItem: item,
          isParent: false,
          depth: 1,
        });
      });
    });
  });
  // Keep old Sewing Department destinations routable without exposing them as
  // sidebar entries. The hourly input remains available inside Daily Production.
  const productionCategory = menu.find((category) => category.key === 'production');
  const dailyProduction = productionCategory?.items?.find((item) => item.key === 'daily-production');
  if (productionCategory && dailyProduction) {
    ['hourly-production', 'production-line', 'order-model'].forEach((key) => {
      targets.push({
        path: modulePath('production', key),
        category: productionCategory,
        item: { key, label: key === 'hourly-production' ? 'Hourly Production' : key === 'production-line' ? 'Production Line' : 'Order / Model', variant: key === 'hourly-production' ? 'hourly-timesheet' : key === 'production-line' ? 'line-status' : 'table', downloadable: key !== 'production-line', sidebarHidden: true },
        parentItem: null,
        isParent: false,
        depth: 0,
        sidebarHidden: true,
      });
    });
  }
  return targets;
}

/**
 * The nested children of one menu item, as clickable targets. Returns [] for an
 * item with no children, so the sidebar can branch on `.length` alone.
 */
export function childTargetsOf(catKey, itemKey) {
  return navigableTargets().filter(
    (t) => t.depth === 1 && t.category?.key === catKey && t.parentItem?.key === itemKey,
  );
}
