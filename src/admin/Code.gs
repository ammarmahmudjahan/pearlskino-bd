/* =========================================================
   PEARLSKINO BD  -  GOOGLE APPS SCRIPT API  (v4)
   Store  +  Admin  +  Customer accounts  +  Notifications
   =========================================================

   HOW TO USE
   ---------------------------------------------------------
   1. Paste this whole file into your Apps Script project (Code.gs).
   2. Run  setupPearlSkino  once (Run menu) and accept permissions.
   3. Deploy > Manage deployments > Edit > New version > Deploy.
      (Keep the same Web app URL: Execute as ME, access ANYONE.)
   4. Project Settings > Time zone > (GMT+06:00) Asia/Dhaka.

   The first sheet of the spreadsheet stays your ORDERS sheet (the
   Google Form response sheet). Every other sheet is created and
   repaired automatically by setupPearlSkino.

   PUBLIC  (GET)   ?action=ping | bootstrap | storeSettings | products |
                   logo | reviews | content | together | product | sitemap
   PUBLIC  (POST)  placeOrder | trackOrder | contact | validateCoupon |
                   customerRegister | customerLogin | customerMe |
                   customerOrders | customerClaimOrder | customerUpdate |
                   customerWishlist | customerForgot | customerReset |
                   submitReview | cartSave | stockNotify | login
   ADMIN   (POST)  everything else, always with {token}. See the router
                   at the bottom of this file (ADMIN_ROUTES).

   SECRETS (API keys / tokens) are kept in Script Properties, never in
   the spreadsheet and never sent to the browser.
   ========================================================= */

const API_VERSION = "5.2.0-courier";

const CONFIG = {
  SETTINGS_SHEET_NAME: "Store Settings",
  PRODUCTS_SHEET_NAME: "Products",
  CATEGORIES_SHEET_NAME: "Categories",

  ORDER_ID_HEADER: "Order ID",
  STATUS_HEADER: "Status",
  DEFAULT_STATUS: "New",

  SESSION_DAYS: 7,
  CUSTOMER_SESSION_DAYS: 30,

  /* legacy owner password (kept so your current login keeps working) */
  PASSWORD_PROPERTY: "PEARLSKINO_ADMIN_PASSWORD_HASH",
  /* the old shipped default. It is NO LONGER used to create any account - it is
     kept only so a still-unchanged old default can be detected and refused. */
  KNOWN_DEFAULT_PASSWORD: "62316231",
  /* optional Script Property: starting owner password for a brand-new sheet */
  OWNER_START_PROPERTY: "PEARLSKINO_OWNER_START",

  /* statuses an order can have, in normal order of progress */
  ALLOWED_STATUSES: [
    "New", "Confirmed", "Processing", "Shipped", "Delivered", "Cancelled", "Returned"
  ],
  /* statuses that no longer count as sales */
  DEAD_STATUSES: ["Cancelled", "Returned"],

  PAYMENT_STATUSES: ["Unpaid", "Pending verification", "Paid", "Refunded"],

  MAX_ITEMS_PER_ORDER: 40,
  MAX_QTY_PER_LINE: 20,
  CONTENT_MAX_LEN: 20000,
  VIDEO_HARD_MAX_MB: 12,
  REVIEW_PHOTO_MAX: 3,
  REVIEW_PHOTO_MAX_KB: 450,
  ABANDONED_KEEP_DAYS: 30,
  BROADCAST_MAX: 100,
  CACHE_SECONDS: 120,
  PBKDF_ROUNDS: 500,
  BACKUP_KEEP: 3,
  TARGET_MARGIN_DEFAULT: 30
};

/* ---------------------------------------------------------
   Role -> permission map
--------------------------------------------------------- */
const PERMISSIONS = {
  owner: ["*"],
  manager: [
    "orders.view", "orders.edit", "orders.trash", "orders.notify", "orders.courier", "orders.bulk",
    "products.view", "products.edit", "products.delete",
    "inventory.view", "inventory.adjust",
    "customers.view", "customers.edit", "customers.broadcast",
    "coupons.manage", "content.edit", "banners.manage", "reviews.moderate",
    "messages.manage", "reports.view", "finance.view",
    "settings.edit", "notifications.test", "activity.view", "backups.view"
  ],
  staff: [
    "orders.view", "orders.edit", "orders.notify", "orders.courier", "orders.bulk",
    "products.view", "inventory.view",
    "customers.view", "messages.manage", "reviews.moderate", "reports.view"
  ]
};

/* ---------------------------------------------------------
   Sheet schemas.   k = key used in code,  h = header text,
   al = extra header spellings accepted,  t = value type
   t:  str | text | num | money | bool | json | phone
--------------------------------------------------------- */
const SCHEMAS = {
  orders: [
    { k: "orderId", h: "Order ID", al: ["orderid", "id"] },
    { k: "timestamp", h: "Timestamp", t: "date", al: ["time", "date", "createdat"] },
    { k: "name", h: "Name", al: ["fullname", "customername"] },
    { k: "phone", h: "Phone", t: "phone", al: ["phonenumber", "mobile"] },
    { k: "email", h: "Email", al: ["emailaddress"] },
    { k: "address", h: "Address", t: "text", al: ["deliveryaddress"] },
    { k: "area", h: "Area" },
    { k: "products", h: "Products", t: "text" },
    { k: "quantity", h: "Quantity", t: "num" },
    { k: "total", h: "Total", t: "money" },
    { k: "payment", h: "Payment" },
    { k: "delivery", h: "Delivery" },
    { k: "note", h: "Note", t: "text", al: ["alittlenote", "customernote"] },
    { k: "costData", h: "Cost Data", t: "text", al: ["costdata", "cost"] },
    { k: "status", h: "Status" },
    { k: "subtotal", h: "Subtotal", t: "money" },
    { k: "discount", h: "Discount", t: "money" },
    { k: "coupon", h: "Coupon" },
    { k: "deliveryCharge", h: "Delivery Charge", t: "money" },
    { k: "zone", h: "Zone" },
    { k: "whatsapp", h: "WhatsApp", t: "phone" },
    { k: "customerId", h: "Customer ID" },
    { k: "items", h: "Items JSON", t: "json" },
    { k: "paymentStatus", h: "Payment Status" },
    { k: "payRef", h: "Payment Ref" },
    { k: "adminNote", h: "Admin Note", t: "text" },
    { k: "cancelReason", h: "Cancel Reason", t: "text" },
    { k: "trashed", h: "Trashed" },
    { k: "source", h: "Source" },
    { k: "stockApplied", h: "Stock Applied" },
    { k: "idemKey", h: "Idempotency Key" },
    { k: "trackingCode", h: "Tracking Code" },
    { k: "updatedAt", h: "Updated At" },
    { k: "courier", h: "Courier" },
    { k: "consignmentId", h: "Consignment ID" },
    { k: "courierStatus", h: "Courier Status" },
    { k: "courierBookedAt", h: "Courier Booked At" },
    { k: "riskScore", h: "Risk Score", t: "num" },
    { k: "riskLevel", h: "Risk Level" },
    { k: "riskNotes", h: "Risk Notes", t: "text" },
    { k: "phone2", h: "Phone 2", t: "phone" },
    { k: "district", h: "District" },
    { k: "courierPref", h: "Courier Choice" },
    { k: "courierNote", h: "Courier Instruction", t: "text" },
    { k: "codOverride", h: "COD Amount" },
    { k: "weightKg", h: "Weight (kg)" },
    { k: "courierFee", h: "Courier Fee" },
    { k: "courierRaw", h: "Courier Raw Status" },
    { k: "courierArea", h: "Courier Area", t: "json" },
    { k: "notifiedKey", h: "Customer Told" },
    { k: "courierPaidAt", h: "Courier Paid At" },
    { k: "courierPaidRef", h: "Courier Paid Ref" }
  ],

  products: [
    { k: "id", h: "Product ID", al: ["ID"] },
    { k: "name", h: "Product Name", al: ["Name"] },
    { k: "category", h: "Category" },
    { k: "status", h: "Status", cap: true },
    { k: "visibility", h: "Visibility", cap: true },
    { k: "price", h: "Sell Price", t: "num", al: ["Price"] },
    { k: "stock", h: "Stock", t: "num" },
    { k: "supplierLink", h: "Supplier Link", t: "text" },
    { k: "supplierPrice", h: "Supplier Price / pc", t: "num" },
    { k: "weightG", h: "Weight / pc (gm)", t: "num", al: ["Weight (g)"] },
    { k: "shipCat", h: "Shipping Category" },
    { k: "lowStock", h: "Reorder Level (blank = default)", t: "num", al: ["Low Stock Threshold"] },
    { k: "notes", h: "Notes", t: "text" },
    { k: "image", h: "Image", t: "text" },
    { k: "brand", h: "Brand" },
    { k: "subtitle", h: "Subtitle" },
    { k: "oldPrice", h: "Old Price", t: "num" },
    { k: "tags", h: "Tags", t: "text" },
    { k: "description", h: "Description", t: "text" },
    { k: "alt", h: "Alt" },
    { k: "images", h: "Images", t: "json" },
    { k: "features", h: "Features", t: "json" },
    { k: "specs", h: "Specs", t: "json" },
    { k: "flags", h: "Flags", t: "json" },
    { k: "variantLabel", h: "Variant Label" },
    { k: "variants", h: "Variants", t: "json" },
    { k: "videos", h: "Videos", t: "json" },
    { k: "sku", h: "SKU" },
    { k: "costPrice", h: "Cost Price", t: "num" },
    { k: "targetMargin", h: "Target Margin %", t: "num" },
    { k: "rating", h: "Rating", t: "num" },
    { k: "reviews", h: "Reviews", t: "num" },
    { k: "createdAt", h: "Created At" },
    { k: "updatedAt", h: "Updated At" }
  ],

  categories: [
    { k: "id", h: "ID" },
    { k: "name", h: "Name" },
    { k: "visibility", h: "Visibility" },
    { k: "sort", h: "Sort", t: "num" },
    { k: "blurb", h: "Blurb", t: "text" }
  ],

  settings: [
    { k: "key", h: "Setting" },
    { k: "value", h: "Value", t: "text" }
  ],

  content: [
    { k: "key", h: "Key" },
    { k: "value", h: "Value", t: "text" },
    { k: "draft", h: "Draft", t: "text" },
    { k: "updatedAt", h: "Updated At" },
    { k: "updatedBy", h: "Updated By" }
  ],

  contentHistory: [
    { k: "id", h: "ID" },
    { k: "time", h: "Time" },
    { k: "key", h: "Key" },
    { k: "oldValue", h: "Old Value", t: "text" },
    { k: "newValue", h: "New Value", t: "text" },
    { k: "actor", h: "Actor" }
  ],

  orderHistory: [
    { k: "time", h: "Time" },
    { k: "orderId", h: "Order ID" },
    { k: "actor", h: "Actor" },
    { k: "action", h: "Action" },
    { k: "from", h: "From" },
    { k: "to", h: "To" },
    { k: "note", h: "Note", t: "text" },
    { k: "visible", h: "Customer Visible" }
  ],

  returns: [
    { k: "id", h: "ID" },
    { k: "orderId", h: "Order ID" },
    { k: "created", h: "Created" },
    { k: "type", h: "Type" },
    { k: "items", h: "Items JSON", t: "json" },
    { k: "amount", h: "Amount", t: "money" },
    { k: "reason", h: "Reason", t: "text" },
    { k: "status", h: "Status" },
    { k: "restock", h: "Restock", t: "bool" },
    { k: "restocked", h: "Restocked", t: "bool" },
    { k: "note", h: "Note", t: "text" },
    { k: "updated", h: "Updated" }
  ],

  /* ---- the SBID-style business tabs (header on row 4, formulas already in the sheet) ---- */
  salesLog: [
    { k: "date", h: "Date", t: "day" },
    { k: "orderId", h: "Order ID" },
    { k: "channel", h: "Channel" },
    { k: "customer", h: "Customer" },
    { k: "product", h: "Product" },
    { k: "qty", h: "Qty", t: "num" },
    { k: "unitPrice", h: "Unit Price", t: "num" },
    { k: "discount", h: "Discount Given (৳)", t: "num" },
    { k: "delivCharged", h: "Delivery Charged to Customer", t: "num" },
    { k: "delivCost", h: "Delivery Cost You Paid", t: "num" },
    { k: "payMethod", h: "Payment Method" },
    { k: "status", h: "Status" },
    { k: "notes", h: "Notes", t: "text" },
    { k: "source", h: "Source" },
    { k: "syncKey", h: "Sync Key" }
  ],

  batches: [
    { k: "batch", h: "Batch ID" },
    { k: "description", h: "Description" },
    { k: "supplier", h: "Platform / Supplier" },
    { k: "orderDate", h: "Order Date", t: "day" },
    { k: "receivedDate", h: "Received Date", t: "day" },
    { k: "status", h: "Status" },
    { k: "method", h: "Estimate Method" }
  ],

  batchPlan: [
    { k: "batch", h: "Batch ID" },
    { k: "product", h: "Product" },
    { k: "qty", h: "Quantity", t: "num" },
    { k: "unitPrice", h: "Unit Price override", t: "num" },
    { k: "sellPrice", h: "Sell Price override", t: "num" },
    { k: "notes", h: "Notes", t: "text" },
    { k: "weightG", h: "Weight / pc override (gm)", t: "num" },
    { k: "ratePerKg", h: "Rate / kg override", t: "num" },
    { k: "lineStatus", h: "Line Status" },
    { k: "recId", h: "Record ID" }
  ],

  purchases: [
    { k: "batch", h: "Batch ID" },
    { k: "date", h: "Order Date", t: "day" },
    { k: "orderCode", h: "Order Code" },
    { k: "product", h: "Product" },
    { k: "qtyReceived", h: "Qty Received", t: "num" },
    { k: "productCost", h: "Product Cost", t: "num" },
    { k: "weightKg", h: "Weight (kg)", t: "num" },
    { k: "cnCourier", h: "CN Courier", t: "num" },
    { k: "intlShipping", h: "Intl Shipping", t: "num" },
    { k: "bdCourier", h: "BD Courier", t: "num" },
    { k: "discount", h: "Discount", t: "num" },
    { k: "paid", h: "Paid", t: "num" },
    { k: "notes", h: "Notes", t: "text" },
    { k: "planRef", h: "Plan Ref" }
  ],

  expenses: [
    { k: "date", h: "Date", t: "day" },
    { k: "category", h: "Category" },
    { k: "description", h: "Description" },
    { k: "batch", h: "Batch ID (optional)" },
    { k: "amount", h: "Amount", t: "num" },
    { k: "paidFrom", h: "Paid From" },
    { k: "notes", h: "Notes", t: "text" },
    { k: "recId", h: "Record ID" }
  ],

  investments: [
    { k: "date", h: "Date", t: "day" },
    { k: "partner", h: "Partner" },
    { k: "kind", h: "Type" },
    { k: "amount", h: "Amount", t: "num" },
    { k: "notes", h: "Note", al: ["Notes"], t: "text" },
    { k: "recId", h: "Record ID" }
  ],

  syncState: [
    { k: "key", h: "Key" },
    { k: "value", h: "Value", t: "num" }
  ],

  inventoryLog: [
    { k: "time", h: "Time" },
    { k: "productId", h: "Product ID" },
    { k: "product", h: "Product" },
    { k: "variantId", h: "Variant" },
    { k: "change", h: "Change", t: "num" },
    { k: "before", h: "Before", t: "num" },
    { k: "after", h: "After", t: "num" },
    { k: "reason", h: "Reason" },
    { k: "ref", h: "Reference" },
    { k: "actor", h: "Actor" }
  ],

  activity: [
    { k: "time", h: "Time" },
    { k: "actor", h: "Actor" },
    { k: "role", h: "Role" },
    { k: "action", h: "Action" },
    { k: "target", h: "Target" },
    { k: "details", h: "Details", t: "text" }
  ],

  notifyLog: [
    { k: "time", h: "Time" },
    { k: "channel", h: "Channel" },
    { k: "to", h: "To" },
    { k: "event", h: "Event" },
    { k: "ref", h: "Reference" },
    { k: "status", h: "Status" },
    { k: "detail", h: "Detail", t: "text" }
  ],

  admins: [
    { k: "id", h: "ID" },
    { k: "username", h: "Username" },
    { k: "name", h: "Name" },
    { k: "role", h: "Role" },
    { k: "hash", h: "Password Hash" },
    { k: "active", h: "Active", t: "bool" },
    { k: "sessionVersion", h: "Session Version", t: "num" },
    { k: "mustChange", h: "Must Change Password", t: "bool" },
    { k: "created", h: "Created" },
    { k: "lastLogin", h: "Last Login" }
  ],

  accounts: [
    { k: "id", h: "ID" },
    { k: "name", h: "Name" },
    { k: "phone", h: "Phone", t: "phone" },
    { k: "email", h: "Email" },
    { k: "hash", h: "Password Hash" },
    { k: "addresses", h: "Addresses JSON", t: "json" },
    { k: "wishlist", h: "Wishlist JSON", t: "json" },
    { k: "sessionVersion", h: "Session Version", t: "num" },
    { k: "created", h: "Created" },
    { k: "lastLogin", h: "Last Login" },
    { k: "resetHash", h: "Reset Code Hash" },
    { k: "resetExpires", h: "Reset Expires", t: "num" },
    { k: "disabled", h: "Disabled", t: "bool" }
  ],

  /* courier fraud-score cache: one row per phone, overwritten (never grows per order) */
  customerRisk: [
    { k: "phone", h: "Phone", t: "phone" },
    { k: "checkedAt", h: "Checked At" },
    { k: "source", h: "Source" },
    { k: "state", h: "State" },
    { k: "deliveredCount", h: "Delivered", t: "num" },
    { k: "cancelledCount", h: "Cancelled", t: "num" },
    { k: "deliveryRatio", h: "Delivery %", t: "num" },
    { k: "cancellationRatio", h: "Cancellation %", t: "num" },
    { k: "totalReports", h: "Fraud Reports", t: "num" },
    { k: "volumeBand", h: "Volume Band" },
    { k: "score", h: "Courier Score", t: "num" },
    { k: "level", h: "Courier Level" },
    { k: "note", h: "Note", t: "text" }
  ],

  /* only failures and important events are logged here (kept to the latest ~200 rows) */
  courierLog: [
    { k: "time", h: "Time" },
    { k: "courier", h: "Courier" },
    { k: "orderId", h: "Order ID" },
    { k: "event", h: "Event" },
    { k: "detail", h: "Detail", t: "text" }
  ],

  /* area / city / thana lists fetched from the couriers on demand (so addresses can be matched) */
  courierAreas: [
    { k: "courier", h: "Courier" },
    { k: "kind", h: "Kind" },
    { k: "id", h: "ID" },
    { k: "name", h: "Name" },
    { k: "parentId", h: "Parent ID" },
    { k: "parentName", h: "Parent" }
  ],

  /* every order created from the bulk tool, with what happened to it */
  bulkOrders: [
    { k: "batchId", h: "Batch" },
    { k: "time", h: "Time" },
    { k: "by", h: "By" },
    { k: "orderId", h: "Order ID" },
    { k: "name", h: "Name" },
    { k: "phone", h: "Phone" },
    { k: "courier", h: "Courier" },
    { k: "result", h: "Result" },
    { k: "detail", h: "Detail", t: "text" }
  ],

  landingPages: [
    { k: "slug", h: "Slug" },
    { k: "title", h: "Title" },
    { k: "active", h: "Active", t: "bool" },
    { k: "productId", h: "Product ID" },
    { k: "headline", h: "Headline", t: "text" },
    { k: "subline", h: "Subheadline", t: "text" },
    { k: "bullets", h: "Bullets", t: "text" },
    { k: "image", h: "Image URL", t: "text" },
    { k: "ctaText", h: "Button Text" },
    { k: "coupon", h: "Coupon Code" },
    { k: "createdAt", h: "Created At" },
    { k: "updatedAt", h: "Updated At" }
  ],

  customerFlags: [
    { k: "phone", h: "Phone", t: "phone" },
    { k: "name", h: "Name" },
    { k: "blocked", h: "Blocked", t: "bool" },
    { k: "blockReason", h: "Block Reason", t: "text" },
    { k: "note", h: "Note", t: "text" },
    { k: "tags", h: "Tags" },
    { k: "hidden", h: "Hidden", t: "bool" },
    { k: "autoFlag", h: "Auto Flag" },
    { k: "updatedAt", h: "Updated At" }
  ],

  coupons: [
    { k: "code", h: "Code" },
    { k: "type", h: "Type" },
    { k: "value", h: "Value", t: "num" },
    { k: "minOrder", h: "Min Order", t: "num" },
    { k: "maxDiscount", h: "Max Discount", t: "num" },
    { k: "starts", h: "Starts", t: "day" },
    { k: "expires", h: "Expires", t: "day" },
    { k: "limit", h: "Usage Limit", t: "num" },
    { k: "perCustomer", h: "Per Customer", t: "num" },
    { k: "used", h: "Used", t: "num" },
    { k: "active", h: "Active", t: "bool" },
    { k: "description", h: "Description", t: "text" },
    { k: "created", h: "Created" }
  ],

  banners: [
    { k: "id", h: "ID" },
    { k: "title", h: "Title" },
    { k: "subtitle", h: "Subtitle", t: "text" },
    { k: "image", h: "Image", t: "text" },
    { k: "link", h: "Link", t: "text" },
    { k: "button", h: "Button Text" },
    { k: "active", h: "Active", t: "bool" },
    { k: "sort", h: "Sort", t: "num" },
    { k: "starts", h: "Starts", t: "day" },
    { k: "ends", h: "Ends", t: "day" }
  ],

  reviews: [
    { k: "id", h: "ID" },
    { k: "productId", h: "Product ID" },
    { k: "name", h: "Name" },
    { k: "customerId", h: "Customer ID" },
    { k: "rating", h: "Rating", t: "num" },
    { k: "title", h: "Title" },
    { k: "body", h: "Body", t: "text" },
    { k: "status", h: "Status" },
    { k: "verified", h: "Verified Purchase", t: "bool" },
    { k: "reply", h: "Store Reply", t: "text" },
    { k: "photos", h: "Photos", t: "json" },
    { k: "created", h: "Created" }
  ],

  messages: [
    { k: "id", h: "ID" },
    { k: "time", h: "Time" },
    { k: "name", h: "Name" },
    { k: "phone", h: "Phone", t: "phone" },
    { k: "email", h: "Email" },
    { k: "message", h: "Message", t: "text" },
    { k: "status", h: "Status" },
    { k: "note", h: "Note", t: "text" }
  ],

  customers: [
    { k: "key", h: "Customer Key" },
    { k: "phone", h: "Phone", t: "phone" },
    { k: "name", h: "Name" },
    { k: "email", h: "Email" },
    { k: "address", h: "Address", t: "text" },
    { k: "area", h: "Area" },
    { k: "source", h: "Source" },
    { k: "created", h: "Created" },
    { k: "lastOrderAt", h: "Last Order At" },
    { k: "deleted", h: "Deleted", t: "bool" },
    { k: "deletedAt", h: "Deleted At" }
  ],

  abandonedCarts: [
    { k: "id", h: "ID" },
    { k: "key", h: "Customer Key" },
    { k: "name", h: "Name" },
    { k: "phone", h: "Phone", t: "phone" },
    { k: "email", h: "Email" },
    { k: "items", h: "Items JSON", t: "json" },
    { k: "total", h: "Total", t: "money" },
    { k: "created", h: "Created" },
    { k: "updated", h: "Updated" },
    { k: "status", h: "Status" },
    { k: "contactedAt", h: "Contacted At" },
    { k: "note", h: "Note", t: "text" }
  ],

  stockAlerts: [
    { k: "id", h: "ID" },
    { k: "productId", h: "Product ID" },
    { k: "variantId", h: "Variant ID" },
    { k: "product", h: "Product" },
    { k: "variantLabel", h: "Variant" },
    { k: "name", h: "Name" },
    { k: "phone", h: "Phone", t: "phone" },
    { k: "email", h: "Email" },
    { k: "created", h: "Created" },
    { k: "status", h: "Status" },
    { k: "restocked", h: "Back In Stock", t: "bool" },
    { k: "notifiedAt", h: "Notified At" },
    { k: "via", h: "Notified Via" }
  ],

  backups: [
    { k: "id", h: "Snapshot ID" },
    { k: "part", h: "Part", t: "num" },
    { k: "time", h: "Time" },
    { k: "actor", h: "Actor" },
    { k: "reason", h: "Reason" },
    { k: "data", h: "Data", t: "text" }
  ]
};

const SHEET_NAMES = {
  orderHistory: "Order History",
  returns: "Returns",
  inventoryLog: "Inventory Log",
  activity: "Activity Log",
  notifyLog: "Notification Log",
  admins: "Admin Users",
  accounts: "Customer Accounts",
  customerFlags: "Customer Flags",
  customerRisk: "Customer Risk",
  courierLog: "Courier Log",
  landingPages: "Landing Pages",
  courierAreas: "Courier Areas",
  bulkOrders: "Bulk Orders",
  coupons: "Coupons",
  banners: "Banners",
  reviews: "Reviews",
  messages: "Messages",
  content: "Site Content",
  contentHistory: "Content History",
  customers: "Customers",
  abandonedCarts: "Abandoned Carts",
  stockAlerts: "Stock Alerts",
  backups: "Catalog Backups",
  syncState: "Sync State",
  purchases: "Purchases",
  expenses: "Expenses",
  investments: "Investments"
};

/* ---------------------------------------------------------
   Store settings.  def = default,  t = type,  pub = sent to
   the public storefront.  Secrets are NOT here (see 09-notify).
--------------------------------------------------------- */
const SETTING_DEFS = {
  /* store */
  storeName: { t: "str", def: "PearlSkino BD", pub: 1 },
  tagline: { t: "str", def: "Pearly Glow", pub: 1 },
  logoUrl: { t: "str", def: "", pub: 1 },
  logoFileId: { t: "str", def: "", pub: 1 },
  logoFileName: { t: "str", def: "", pub: 1 },
  /* contact */
  phone: { t: "phone", def: "01577100162", pub: 1 },
  email: { t: "str", def: "ammageddonmadmax@gmail.com", pub: 1 },
  storeAddress: { t: "text", def: "", pub: 1 },
  whatsappEnabled: { t: "bool", def: true, pub: 1 },
  whatsappNumber: { t: "phone", def: "01577100162", pub: 1 },
  messengerEnabled: { t: "bool", def: true, pub: 1 },
  messengerUrl: { t: "str", def: "https://m.me/pearlskinobd", pub: 1 },
  /* social */
  facebookUrl: { t: "str", def: "", pub: 1 },
  instagramUrl: { t: "str", def: "", pub: 1 },
  tiktokUrl: { t: "str", def: "", pub: 1 },
  youtubeUrl: { t: "str", def: "", pub: 1 },
  /* delivery */
  deliveryCharge: { t: "num", def: 99, pub: 1 },
  freeDeliveryThreshold: { t: "num", def: 0, pub: 1 },
  deliveryZones: { t: "json", def: [], pub: 1 },
  /* payment */
  codEnabled: { t: "bool", def: true, pub: 1 },
  pickupEnabled: { t: "bool", def: true, pub: 1 },
  bkashEnabled: { t: "bool", def: false, pub: 1 },
  bkashNumber: { t: "str", def: "", pub: 1 },
  bkashType: { t: "str", def: "Personal", pub: 1 },
  bkashInstructions: { t: "text", def: "Send the total amount to our bKash number, then enter the transaction ID and the number you paid from.", pub: 1 },
  /* orders / accounts */
  minOrderAmount: { t: "num", def: 0, pub: 1 },
  guestCheckout: { t: "bool", def: true, pub: 1 },
  accountsEnabled: { t: "bool", def: true, pub: 1 },
  reviewsEnabled: { t: "bool", def: true, pub: 1 },
  reviewsAutoApprove: { t: "bool", def: false, pub: 0 },
  maintenanceMode: { t: "bool", def: false, pub: 1 },
  maintenanceMessage: { t: "text", def: "We are updating the store. Please check back soon.", pub: 1 },
  /* admin / inventory */
  lowStockThreshold: { t: "num", def: 3, pub: 0 },
  autoRefreshSeconds: { t: "num", def: 30, pub: 1 },
  /* homepage */
  homeSections: { t: "json", def: { marquee: true, hero: true, banners: true, flags: true, categories: true, recent: true, reviews: true, cta: true }, pub: 1 },
  homeCategoryLimit: { t: "num", def: 5, pub: 1 },
  homeFlagSections: {
    t: "json", pub: 1,
    def: {
      new: { on: true, limit: 8 },
      trending: { on: true, limit: 8 },
      featured: { on: true, limit: 8 },
      deal: { on: true, limit: 8 }
    }
  },
  /* storefront helpers (all can be switched off) */
  urgencyEnabled: { t: "bool", def: true, pub: 1 },
  urgencyThreshold: { t: "num", def: 5, pub: 1 },
  freeShipBar: { t: "bool", def: true, pub: 1 },
  welcomeCouponCode: { t: "str", def: "", pub: 1 },
  welcomeCouponAuto: { t: "bool", def: true, pub: 1 },
  stickyBarEnabled: { t: "bool", def: true, pub: 1 },
  recentlyViewedEnabled: { t: "bool", def: true, pub: 1 },
  liveSearchEnabled: { t: "bool", def: true, pub: 1 },
  relatedEnabled: { t: "bool", def: true, pub: 1 },
  togetherEnabled: { t: "bool", def: true, pub: 1 },
  stockAlertsEnabled: { t: "bool", def: true, pub: 1 },
  abandonedCartsEnabled: { t: "bool", def: true, pub: 1 },
  reviewPhotosEnabled: { t: "bool", def: true, pub: 1 },
  videoUploadMaxMb: { t: "num", def: 10, pub: 1 },
  /* admin-side helpers */
  abandonedMinutes: { t: "num", def: 60, pub: 0 },
  abandonedTemplate: { t: "text", def: "Hi {name}, you left something in your bag at {store}: {items}. Finish your order here: {link}", pub: 0 },
  restockTemplate: { t: "text", def: "Hi {name}, good news! {product} is back in stock at {store}. Order here: {link}", pub: 0 },
  vipMinSpent: { t: "num", def: 10000, pub: 0 },
  vipMinOrders: { t: "num", def: 5, pub: 0 },
  inactiveDays: { t: "num", def: 60, pub: 0 },
  notifyLowStockDigest: { t: "bool", def: true, pub: 0 },
  invoiceFooter: { t: "text", def: "Thank you for shopping with us!", pub: 0 },
  /* SEO + analytics */
  siteUrl: { t: "str", def: "https://pearlskino-bd.vercel.app", pub: 1 },
  seoTitle: { t: "str", def: "PearlSkino BD | Skincare & Fragrance in Bangladesh", pub: 1 },
  seoDescription: { t: "text", def: "Authentic skincare, cosmetics and fragrances, carefully selected and delivered across Bangladesh.", pub: 1 },
  seoKeywords: { t: "str", def: "skincare, fragrance, perfume, cosmetics, Bangladesh", pub: 1 },
  seoImage: { t: "str", def: "", pub: 1 },
  seoIndex: { t: "bool", def: true, pub: 1 },
  fbPixelId: { t: "str", def: "", pub: 1 },
  gaMeasurementId: { t: "str", def: "", pub: 1 },
  googleSiteVerification: { t: "str", def: "", pub: 1 },
  /* notifications (non-secret part) */
  notifyEmailEnabled: { t: "bool", def: true, pub: 0 },
  notifyEmailTo: { t: "str", def: "ammageddonmadmax@gmail.com", pub: 0 },
  notifyChannel: { t: "str", def: "none", pub: 0 },
  notifyPhone: { t: "phone", def: "01577100162", pub: 0 },
  notifyOnNewOrder: { t: "bool", def: true, pub: 0 },
  notifyOnLowStock: { t: "bool", def: true, pub: 0 },
  customerEmailEnabled: { t: "bool", def: true, pub: 0 },
  customerWhatsappMode: { t: "str", def: "button", pub: 0 },
  customerNotifyStatuses: { t: "json", def: ["Confirmed", "Shipped", "Delivered", "Cancelled"], pub: 0 },
  emailSenderName: { t: "str", def: "PearlSkino BD", pub: 0 },
  waTemplates: {
    t: "json", pub: 0,
    def: {
      New: "Hi {name}, we received your order {orderId} (total {total}). Thank you for choosing {store}!",
      Confirmed: "Hi {name}, your order {orderId} is confirmed. We will pack it with care. Track: {trackUrl}",
      Processing: "Hi {name}, we are preparing your order {orderId}. Track: {trackUrl}",
      Shipped: "Hi {name}, your order {orderId} is on the way! Total to pay: {total}. Track: {trackUrl}",
      Delivered: "Hi {name}, your order {orderId} was delivered. We hope you love it! - {store}",
      Cancelled: "Hi {name}, your order {orderId} has been cancelled. Please message us if you need help. - {store}",
      Returned: "Hi {name}, we have recorded the return for order {orderId}. - {store}"
    }
  }
};

/* secrets live only in Script Properties */
const SECRET_KEYS = [
  "CALLMEBOT_APIKEY",
  "TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID",
  "META_WA_TOKEN", "META_WA_PHONE_ID", "META_WA_LANG",
  "META_WA_TEMPLATE_ADMIN", "META_WA_TEMPLATE_CUSTOMER",
  "STEADFAST_API_KEY", "STEADFAST_SECRET_KEY", "STEADFAST_WEBHOOK_KEY",
  "PATHAO_CLIENT_ID", "PATHAO_CLIENT_SECRET", "PATHAO_EMAIL", "PATHAO_PASSWORD",
  "REDX_API_TOKEN",
  "ECOURIER_API_KEY", "ECOURIER_API_SECRET", "ECOURIER_USER_ID",
  "PAPERFLY_USERNAME", "PAPERFLY_PASSWORD", "PAPERFLY_KEY",
  "CARRYBEE_CLIENT_ID", "CARRYBEE_CLIENT_SECRET"
];
/* =========================================================
   UTILITIES
========================================================= */

function fail(message, code) {
  const error = new Error(message);
  error.api = true;
  error.code = code || "bad_request";
  throw error;
}

function tz() {
  return Session.getScriptTimeZone() || "Asia/Dhaka";
}

function nowStr() {
  return Utilities.formatDate(new Date(), tz(), "yyyy-MM-dd HH:mm:ss");
}

function todayStr() {
  return Utilities.formatDate(new Date(), tz(), "yyyy-MM-dd");
}

function str(value) {
  return value === null || value === undefined ? "" : String(value).trim();
}

/* A cell that starts with = + - @ is read by Google Sheets as a formula.
   Customer text must never become one, so such text gets a leading space
   (it is stored as plain text, and str() trims it again when read back). */
function formulaSafe(text) {
  return /^[=+\-@\t\r]/.test(text) ? " " + text : text;
}

function clip(value, max) {
  const s = str(value);
  return s.length > max ? s.slice(0, max) : s;
}

function num(value, fallback) {
  if (value === "" || value === null || value === undefined) {
    return fallback === undefined ? 0 : fallback;
  }
  const n = Number(value);
  return isFinite(n) ? n : (fallback === undefined ? 0 : fallback);
}

function taka(value) {
  return Math.round(Number(value) || 0);
}

function boolOf(value, fallback) {
  if (value === true || value === false) return value;
  if (value === null || value === undefined || value === "") {
    return fallback === undefined ? false : fallback;
  }
  const s = String(value).trim().toLowerCase();
  if (["true", "yes", "y", "1", "on", "checked"].indexOf(s) !== -1) return true;
  if (["false", "no", "n", "0", "off"].indexOf(s) !== -1) return false;
  return fallback === undefined ? false : fallback;
}

function jsonOf(value, fallback) {
  if (value && typeof value === "object") return value;
  const s = str(value);
  if (!s) return fallback;
  try {
    return JSON.parse(s);
  } catch (error) {
    return fallback;
  }
}

function uid(prefix) {
  return (prefix || "") + Utilities.getUuid().replace(/-/g, "").slice(0, 10);
}

function listOf(value) {
  if (Array.isArray(value)) return value;
  return [];
}

function pickKeys(source, keys) {
  const out = {};
  keys.forEach(function (key) {
    if (source && source[key] !== undefined) out[key] = source[key];
  });
  return out;
}

/* ---------------------------------------------------------
   PHONE NUMBERS  (kept exactly compatible with the old code)
--------------------------------------------------------- */
function normalizePhone(value) {
  let phone = str(value).replace(/[\u09E6-\u09EF]/g, function (d) { return String(d.charCodeAt(0) - 0x09E6); }).replace(/[\s()\-]/g, "");
  if (!phone) return "";
  if (phone.indexOf("+880") === 0) phone = "0" + phone.slice(4);
  else if (/^880\d{10}$/.test(phone)) phone = "0" + phone.slice(3);
  else if (/^\d{10}$/.test(phone)) phone = "0" + phone;
  return phone;
}

function isBdMobile(phone) {
  return /^01[3-9]\d{8}$/.test(normalizePhone(phone));
}

function phoneIntl(value) {
  const phone = normalizePhone(value);
  if (!phone) return "";
  if (phone.charAt(0) === "0") return "880" + phone.slice(1);
  return phone.replace(/\D/g, "");
}

function buildWhatsAppUrl(number, text) {
  const intl = phoneIntl(number);
  if (!intl) return "";
  return "https://wa.me/" + intl + (text ? "?text=" + encodeURIComponent(text) : "");
}

function parseAmount(value) {
  if (typeof value === "number") return isFinite(value) ? value : 0;
  const cleaned = str(value).replace(/[^0-9.\-]/g, "");
  if (!cleaned) return 0;
  const n = Number(cleaned);
  return isFinite(n) ? n : 0;
}

function formatCell(value) {
  if (value instanceof Date) {
    return Utilities.formatDate(value, tz(), "yyyy-MM-dd HH:mm:ss");
  }
  if (value === null || value === undefined) return "";
  return String(value);
}

function isEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(str(value));
}

function isHttpUrl(value) {
  return /^https?:\/\/[^\s]+$/i.test(str(value));
}

function safeUrl(value) {
  const s = str(value);
  if (!s) return "";
  if (/^https?:\/\//i.test(s) || s.charAt(0) === "/") return s;
  return "";
}

/* ---------------------------------------------------------
   TEXT HELPERS
--------------------------------------------------------- */
function canonKey(value) {
  return str(value).replace(/\s+/g, " ").toLowerCase();
}

function squash(value) {
  return str(value).replace(/\s+/g, " ");
}

function titleCaseIfFlat(value) {
  const s = squash(value);
  if (s && (s === s.toLowerCase() || s === s.toUpperCase())) {
    return s.toLowerCase().replace(/(^|\s)(\S)/g, function (m, a, b) {
      return a + b.toUpperCase();
    });
  }
  return s;
}

function slugify(value) {
  return str(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

function escapeHtml(value) {
  return String(value === null || value === undefined ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function fmtMoney(value) {
  const n = taka(value);
  return "৳" + String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

function fillTemplate(template, vars) {
  return String(template || "").replace(/\{(\w+)\}/g, function (m, key) {
    return vars[key] === undefined || vars[key] === null ? "" : String(vars[key]);
  });
}

/* ---------------------------------------------------------
   DATES (everything is stored as "yyyy-MM-dd HH:mm:ss" text)
--------------------------------------------------------- */
function dayOf(timeString) {
  return str(timeString).slice(0, 10);
}

function parseDay(day) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(str(day));
  if (!m) return null;
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
}

function addDays(day, delta) {
  const d = parseDay(day);
  if (!d) return day;
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

function monthOf(day) {
  return str(day).slice(0, 7);
}

/* ---------------------------------------------------------
   CRYPTO HELPERS
--------------------------------------------------------- */
function bytesToHex(bytes) {
  return bytes.map(function (b) {
    const v = b < 0 ? b + 256 : b;
    return (v < 16 ? "0" : "") + v.toString(16);
  }).join("");
}

function sha256Hex(text) {
  return bytesToHex(
    Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(text), Utilities.Charset.UTF_8)
  );
}

function hmacHex(data, key) {
  return bytesToHex(Utilities.computeHmacSha256Signature(String(data), String(key)));
}

function secretKey() {
  const properties = PropertiesService.getScriptProperties();
  let key = properties.getProperty("PS_SECRET");
  if (!key) {
    key = Utilities.getUuid() + Utilities.getUuid() + Utilities.getUuid();
    properties.setProperty("PS_SECRET", key);
  }
  return key;
}

function sign(data) {
  return hmacHex(data, secretKey()).slice(0, 40);
}

function constantTimeEquals(a, b) {
  const x = String(a);
  const y = String(b);
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
}

function randomDigits(length) {
  let out = "";
  while (out.length < length) {
    out += String(parseInt(Utilities.getUuid().replace(/-/g, "").slice(0, 8), 16)).replace(/\D/g, "");
  }
  return out.slice(0, length);
}

function b64urlEncode(text) {
  return Utilities.base64EncodeWebSafe(String(text), Utilities.Charset.UTF_8).replace(/=+$/, "");
}

function b64urlDecode(text) {
  let s = String(text);
  while (s.length % 4) s += "=";
  const bytes = Utilities.base64DecodeWebSafe(s);
  return Utilities.newBlob(bytes).getDataAsString("UTF-8");
}

/* salted + iterated password hash.  format  v2$rounds$salt$hash  */
function makePasswordHash(password) {
  const salt = Utilities.getUuid().replace(/-/g, "").slice(0, 16);
  const rounds = CONFIG.PBKDF_ROUNDS;
  let digest = salt + ":" + password;
  for (let i = 0; i < rounds; i++) {
    digest = hmacHex(digest, salt + ":" + password);
  }
  return "v2$" + rounds + "$" + salt + "$" + digest;
}

function checkPasswordHash(password, stored) {
  const hash = str(stored);
  if (!hash) return false;
  if (hash.indexOf("v2$") === 0) {
    const parts = hash.split("$");
    if (parts.length !== 4) return false;
    const rounds = Number(parts[1]);
    const salt = parts[2];
    let digest = salt + ":" + password;
    for (let i = 0; i < rounds; i++) {
      digest = hmacHex(digest, salt + ":" + password);
    }
    return constantTimeEquals(digest, parts[3]);
  }
  /* legacy unsalted sha-256 (old owner password) */
  return constantTimeEquals(sha256Hex(password), hash);
}

function hashRounds(stored) {
  const parts = str(stored).split("$");
  return parts.length === 4 && parts[0] === "v2" ? Number(parts[1]) || 0 : 0;
}

function isLegacyHash(stored) {
  return str(stored).indexOf("v2$") !== 0;
}

/* ---------------------------------------------------------
   SCRIPT PROPERTIES (read once per request)
--------------------------------------------------------- */
let _propsMemo = null;

function allProps() {
  if (!_propsMemo) _propsMemo = PropertiesService.getScriptProperties().getProperties() || {};
  return _propsMemo;
}

function getProp(key, fallback) {
  const v = allProps()[key];
  return v === undefined || v === null || v === "" ? (fallback === undefined ? "" : fallback) : v;
}

function setProp(key, value) {
  PropertiesService.getScriptProperties().setProperty(key, String(value));
  allProps()[key] = String(value);
}

function deleteProp(key) {
  PropertiesService.getScriptProperties().deleteProperty(key);
  delete allProps()[key];
}

/* ---------------------------------------------------------
   LOCK  (re-entrant inside one execution)
--------------------------------------------------------- */
let _lockDepth = 0;

function withLock(fn, waitMs) {
  if (_lockDepth > 0) return fn();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(waitMs || 25000)) {
    fail("The store is busy right now. Please try again in a moment.", "busy");
  }
  _lockDepth = 1;
  try {
    return fn();
  } finally {
    _lockDepth = 0;
    try { lock.releaseLock(); } catch (error) { /* ignore */ }
  }
}

/* ---------------------------------------------------------
   CACHE  (chunked, versioned)
--------------------------------------------------------- */
const CACHE_CHUNK = 30000;

function cacheGet(key) {
  try {
    const cache = CacheService.getScriptCache();
    const head = cache.get(key);
    if (!head) return null;
    if (head.charAt(0) !== "#") return JSON.parse(head);
    const count = Number(head.slice(1));
    const keys = [];
    for (let i = 0; i < count; i++) keys.push(key + ":" + i);
    const parts = cache.getAll(keys);
    let text = "";
    for (let j = 0; j < count; j++) {
      const piece = parts[key + ":" + j];
      if (piece === undefined || piece === null) return null;
      text += piece;
    }
    return JSON.parse(text);
  } catch (error) {
    return null;
  }
}

function cachePut(key, value, seconds) {
  try {
    const cache = CacheService.getScriptCache();
    const text = JSON.stringify(value);
    const ttl = seconds || CONFIG.CACHE_SECONDS;
    if (text.length <= CACHE_CHUNK) {
      cache.put(key, text, ttl);
      return;
    }
    const chunks = {};
    let count = 0;
    for (let i = 0; i < text.length; i += CACHE_CHUNK) {
      chunks[key + ":" + count] = text.slice(i, i + CACHE_CHUNK);
      count++;
    }
    cache.putAll(chunks, ttl);
    cache.put(key, "#" + count, ttl);
  } catch (error) {
    /* cache is only an optimisation */
  }
}

function cacheDelete(key) {
  try {
    CacheService.getScriptCache().remove(key);
  } catch (error) { /* ignore */ }
}

function versionOf(name) {
  return getProp("PS_V_" + name, "0");
}

function bumpVersion() {
  const names = Array.prototype.slice.call(arguments);
  names.forEach(function (name) {
    setProp("PS_V_" + name, String(new Date().getTime()) + randomDigits(3));
  });
}

function cached(name, builder) {
  const key = "ps:" + name + ":" + versionOf(name);
  const hit = cacheGet(key);
  if (hit !== null) return hit;
  const fresh = builder();
  cachePut(key, fresh);
  return fresh;
}

/* ---------------------------------------------------------
   RATE LIMIT  (best-effort, via cache)
--------------------------------------------------------- */
function rateLimit(key, max, seconds, message) {
  try {
    const cache = CacheService.getScriptCache();
    const k = "rl:" + key;
    const current = Number(cache.get(k) || 0);
    if (current >= max) {
      fail(message || "Too many attempts. Please wait a few minutes and try again.", "rate_limited");
    }
    cache.put(k, String(current + 1), seconds);
  } catch (error) {
    if (error && error.api) throw error;
  }
}

/* look only (does not count) */
function rateCheck(key, max, message) {
  try {
    const current = Number(CacheService.getScriptCache().get("rl:" + key) || 0);
    if (current >= max) fail(message || "Too many attempts. Please wait a few minutes and try again.", "rate_limited");
  } catch (error) {
    if (error && error.api) throw error;
  }
}

/* count one event */
function rateHit(key, seconds) {
  try {
    const cache = CacheService.getScriptCache();
    const k = "rl:" + key;
    cache.put(k, String(Number(cache.get(k) || 0) + 1), seconds);
  } catch (error) { /* best effort */ }
}

function rateReset(key) {
  cacheDelete("rl:" + key);
}

/* ---------------------------------------------------------
   OUTPUT
--------------------------------------------------------- */
function jsonResponse(data) {
  return ContentService
    .createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}
/* =========================================================
   TBL  -  tiny table layer on top of a sheet
   Matches columns by header text (case/space-insensitive),
   adds missing columns at the end, never reorders or removes
   anything you have in the sheet.
========================================================= */

function normHeader(value) {
  return String(value === null || value === undefined ? "" : value)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

const TEXT_TYPES = { str: 1, text: 1, phone: 1, day: 1, json: 1 };

/* The sheet that receives Google Form answers and website orders.
   1) a tab named "Form responses N" (what Google creates for a linked Form)
   2) a tab named "Orders"
   3) the very first tab, when it already looks like an order sheet
   4) otherwise a new "Orders" tab is created in front of everything */
function findOrdersSheet(ss) {
  const sheets = ss.getSheets();
  for (let i = 0; i < sheets.length; i++) {
    if (/^form responses/i.test(sheets[i].getName())) return sheets[i];
  }
  for (let i = 0; i < sheets.length; i++) {
    if (sheets[i].getName().toLowerCase() === "orders") return sheets[i];
  }
  const first = sheets[0];
  if (first) {
    const width = Math.max(first.getLastColumn(), 1);
    const heads = first.getRange(1, 1, 1, width).getValues()[0].map(normHeader);
    if (heads.indexOf("timestamp") !== -1 || heads.indexOf("orderid") !== -1 || first.getLastRow() <= 1) return first;
  }
  return null;
}

class Tbl {
  /* opts:  first      - this table is the orders sheet
            isRow      - decides whether a row holds data
            headerRow  - row number of the header (default 1)
            prefilled  - the tab has formulas in columns the backend does not own:
                         never delete rows, never write outside schema columns,
                         new rows go into the first empty row
            optional   - the tab may be missing (then reads are empty, writes fail) */
  constructor(name, schema, opts) {
    this.name = name;
    this.schema = schema;
    this.opts = opts || {};
    this._sheet = null;
    this._cols = null;
    this._headers = null;
    this._rows = null;
  }

  hr() { return this.opts.headerRow || 1; }
  dataFirst() { return this.hr() + 1; }

  /* is the tab there?  (never creates anything) */
  exists() {
    if (this._cols) return true;
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    if (this.opts.first) return true;
    return !!ss.getSheetByName(this.name);
  }

  /* ---- open / repair ---- */
  open() {
    if (this._cols) return this._sheet;
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    let sheet = this.opts.first ? findOrdersSheet(ss) : ss.getSheetByName(this.name);
    let created = false;
    if (sheet && this.opts.detect && !this._detected) {
      this._detected = true;
      Object.assign(this.opts, this.opts.detect(sheet));
    }
    const hr = this.hr();
    if (!sheet) {
      if (this.opts.optional) fail("The \"" + this.name + "\" tab is missing. Add the PearlSkino Business Manager tabs to this spreadsheet first.", "missing_tab");
      sheet = this.opts.first ? ss.insertSheet("Orders", 0) : ss.insertSheet(this.name);
      created = true;
    }
    const lastCol = Math.max(sheet.getLastColumn(), 1);
    let headers = sheet.getRange(hr, 1, 1, lastCol).getValues()[0].map(function (h) {
      return String(h === null || h === undefined ? "" : h).trim();
    });
    if (headers.every(function (h) { return h === ""; })) headers = [];

    const cols = {};
    const used = {};
    this.schema.forEach(function (def) {
      const wanted = [normHeader(def.h), normHeader(def.k)].concat((def.al || []).map(normHeader));
      for (let i = 0; i < headers.length; i++) {
        if (!used[i] && wanted.indexOf(normHeader(headers[i])) !== -1) {
          cols[def.k] = i;
          used[i] = true;
          break;
        }
      }
    });

    const missing = this.schema.filter(function (def) { return cols[def.k] === undefined; });
    if (missing.length) {
      const start = headers.length;
      sheet.getRange(hr, start + 1, 1, missing.length).setValues([missing.map(function (d) { return d.h; })]);
      missing.forEach(function (def, i) {
        cols[def.k] = start + i;
        headers.push(def.h);
      });
      try {
        sheet.getRange(hr, 1, 1, headers.length).setFontWeight("bold");
        if (hr === 1 && (created || start === 0)) sheet.setFrozenRows(1);
      } catch (error) { /* cosmetic */ }
    }

    this._sheet = sheet;
    this._cols = cols;
    this._headers = headers;
    this.applyColumnFormats(false);
    return sheet;
  }

  applyColumnFormats(force) {
    /* business tabs carry their own number formats */
    if (this.opts.prefilled) return;
    const signature = this.schema.map(function (d) { return d.k + ":" + (d.t || "str"); }).join(",");
    const prop = "PS_FMT_" + this.name;
    if (!force && getProp(prop) === signature) return;
    try {
      const sheet = this._sheet;
      const first = this.dataFirst();
      const rows = Math.max(sheet.getMaxRows() - first + 1, 1);
      const self = this;
      this.schema.forEach(function (def) {
        if (TEXT_TYPES[def.t || "str"]) {
          sheet.getRange(first, self._cols[def.k] + 1, rows, 1).setNumberFormat("@");
        }
      });
      setProp(prop, signature);
    } catch (error) { /* cosmetic only */ }
  }

  headers() {
    this.open();
    return this._headers.slice();
  }

  invalidate() {
    this._rows = null;
  }

  /* contiguous groups of schema columns, e.g. [[0,12],[20,40]] (0-based, inclusive) */
  runs() {
    this.open();
    const idx = this.schema.map(function (d) { return this._cols[d.k]; }, this).sort(function (a, b) { return a - b; });
    const out = [];
    idx.forEach(function (c) {
      const last = out[out.length - 1];
      if (last && c === last[1] + 1) last[1] = c;
      else if (!last || c > last[1]) out.push([c, c]);
    });
    return out;
  }

  /* ---- value conversion ---- */
  readValue(def, raw) {
    const type = def.t || "str";
    switch (type) {
      case "num": return num(raw, 0);
      case "money": return parseAmount(raw);
      case "bool": return boolOf(raw, false);
      case "json": return jsonOf(raw, null);
      case "phone": return normalizePhone(formatCell(raw));
      case "date": return formatCell(raw);
      case "day": return raw instanceof Date
        ? Utilities.formatDate(raw, tz(), "yyyy-MM-dd")
        : str(raw);
      default: return str(formatCell(raw));
    }
  }

  writeValue(def, value) {
    const type = def.t || "str";
    if (value === null || value === undefined) return "";
    if (value instanceof Date) return value;
    switch (type) {
      case "num":
      case "money": return value === "" ? "" : num(value, 0);
      case "bool": return value === true || value === "true" ? true : false;
      case "json": return typeof value === "string" ? value : JSON.stringify(value);
      case "date": return value;
      default: {
        const text = formulaSafe(String(value));
        return def.cap && text ? text.charAt(0).toUpperCase() + text.slice(1) : text;
      }
    }
  }

  formatOf(def) {
    const type = def.t || "str";
    if (def.k === "timestamp" && this.opts.first) return "yyyy-mm-dd hh:mm:ss";
    if (TEXT_TYPES[type]) return "@";
    return "General";
  }

  isRow(obj) {
    if (this.opts.isRow) return this.opts.isRow(obj);
    const first = this.schema[0].k;
    return str(obj[first]) !== "";
  }

  /* ---- read ---- */
  readAll(force) {
    if (this._rows && !force) return this._rows;
    if (this.opts.optional && !this.exists()) {
      this._rows = [];
      return this._rows;
    }
    const sheet = this.open();
    const lastRow = sheet.getLastRow();
    const first = this.dataFirst();
    const width = this._headers.length;
    const rows = [];
    if (lastRow >= first) {
      const values = sheet.getRange(first, 1, lastRow - first + 1, width).getValues();
      for (let r = 0; r < values.length; r++) {
        const raw = values[r];
        const obj = { _row: r + first };
        for (let s = 0; s < this.schema.length; s++) {
          const def = this.schema[s];
          obj[def.k] = this.readValue(def, raw[this._cols[def.k]]);
        }
        if (this.isRow(obj)) rows.push(obj);
      }
    }
    this._rows = rows;
    return rows;
  }

  find(predicate) {
    const rows = this.readAll();
    for (let i = 0; i < rows.length; i++) {
      if (predicate(rows[i])) return rows[i];
    }
    return null;
  }

  findBy(key, value, loose) {
    const want = loose ? canonKey(value) : str(value);
    return this.find(function (row) {
      return (loose ? canonKey(row[key]) : str(row[key])) === want;
    });
  }

  filter(predicate) {
    return this.readAll().filter(predicate);
  }

  /* ---- write ---- */
  _fullRow(obj, width, formats) {
    const row = [];
    for (let i = 0; i < width; i++) {
      row.push("");
      if (formats) formats.push("General");
    }
    for (let s = 0; s < this.schema.length; s++) {
      const def = this.schema[s];
      const col = this._cols[def.k];
      if (formats) formats[col] = this.formatOf(def);
      if (obj[def.k] !== undefined) row[col] = this.writeValue(def, obj[def.k]);
    }
    return row;
  }

  /* last usable data row of a prefilled tab */
  capacityLast() {
    const sheet = this.open();
    const first = this.dataFirst();
    return this.opts.capacity ? first + this.opts.capacity - 1 : Math.max(sheet.getMaxRows(), sheet.getLastRow());
  }

  /* first empty rows (by the key column) of a prefilled tab, up to `count` */
  _freeRows(count) {
    const sheet = this.open();
    const first = this.dataFirst();
    const keyCol = this._cols[this.opts.keyKey || this.schema[0].k];
    const lastRow = Math.max(sheet.getLastRow(), first);
    const capLast = this.capacityLast();
    const scanTo = Math.min(lastRow, capLast);
    const keys = sheet.getRange(first, keyCol + 1, scanTo - first + 1, 1).getValues();
    const free = [];
    const test = this.opts.isEmptyKey || function (v) { return str(v) === ""; };
    for (let i = 0; i < keys.length && free.length < count; i++) {
      if (test(keys[i][0])) free.push(first + i);
    }
    for (let r = scanTo + 1; r <= capLast && free.length < count; r++) free.push(r);
    return free;
  }

  /* write one row object into row number `rowNumber`, touching only schema columns */
  _writeRowRuns(rowNumber, obj, onlyDefined) {
    const sheet = this.open();
    const self = this;
    this.runs().forEach(function (run) {
      const vals = [];
      let any = false;
      for (let c = run[0]; c <= run[1]; c++) {
        const def = self._defAt(c);
        const v = obj[def.k];
        if (v === undefined) vals.push(onlyDefined ? null : "");
        else { vals.push(self.writeValue(def, v)); any = true; }
      }
      if (!any) return;
      if (vals.indexOf(null) === -1) {
        sheet.getRange(rowNumber, run[0] + 1, 1, vals.length).setValues([vals]);
      } else {
        /* partially defined run: write the defined cells one by one */
        for (let k = 0; k < vals.length; k++) {
          if (vals[k] !== null) sheet.getRange(rowNumber, run[0] + k + 1).setValue(vals[k]);
        }
      }
    });
  }

  _defAt(colIndex) {
    if (!this._byCol) {
      this._byCol = {};
      for (let s = 0; s < this.schema.length; s++) this._byCol[this._cols[this.schema[s].k]] = this.schema[s];
    }
    return this._byCol[colIndex];
  }

  append(obj) {
    const sheet = this.open();
    if (this.opts.prefilled) {
      const free = this._freeRows(1);
      if (!free.length) fail("The \"" + this.name + "\" tab is full. Copy its last row down to add more rows.", "tab_full");
      this._writeRowRuns(free[0], obj, false);
      this.invalidate();
      return free[0];
    }
    const width = this._headers.length;
    const formats = [];
    const row = this._fullRow(obj, width, formats);
    const target = Math.max(sheet.getLastRow(), this.hr()) + 1;
    const range = sheet.getRange(target, 1, 1, width);
    range.setNumberFormats([formats]);
    range.setValues([row]);
    this.invalidate();
    return target;
  }

  /* add many rows with one sheet write (fast backfills) */
  appendMany(list) {
    if (!list || !list.length) return;
    const sheet = this.open();
    if (this.opts.prefilled) {
      const free = this._freeRows(list.length);
      if (free.length < list.length) fail("The \"" + this.name + "\" tab is full. Copy its last row down to add more rows.", "tab_full");
      /* group consecutive free rows into blocks, one write per block per run */
      let i = 0;
      const runs = this.runs();
      while (i < list.length) {
        let j = i;
        while (j + 1 < list.length && free[j + 1] === free[j] + 1) j++;
        const count = j - i + 1;
        for (let r = 0; r < runs.length; r++) {
          const run = runs[r];
          const block = [];
          for (let n = i; n <= j; n++) {
            const vals = [];
            for (let c = run[0]; c <= run[1]; c++) {
              const def = this._defAt(c);
              vals.push(list[n][def.k] === undefined ? "" : this.writeValue(def, list[n][def.k]));
            }
            block.push(vals);
          }
          sheet.getRange(free[i], run[0] + 1, count, run[1] - run[0] + 1).setValues(block);
        }
        i = j + 1;
      }
      this.invalidate();
      return;
    }
    const width = this._headers.length;
    const values = [];
    const formats = [];
    for (let n = 0; n < list.length; n++) {
      const fmt = [];
      values.push(this._fullRow(list[n], width, fmt));
      formats.push(fmt);
    }
    const start = Math.max(sheet.getLastRow(), this.hr()) + 1;
    const lastNeeded = start + values.length - 1;
    if (sheet.getMaxRows() < lastNeeded) sheet.insertRowsAfter(sheet.getMaxRows(), lastNeeded - sheet.getMaxRows());
    const range = sheet.getRange(start, 1, values.length, width);
    range.setNumberFormats(formats);
    range.setValues(values);
    this.invalidate();
  }

  update(rowNumber, patch) {
    const sheet = this.open();
    const keys = Object.keys(patch).filter(function (k) { return this._cols[k] !== undefined; }, this);
    if (!keys.length) return;
    const defs = {};
    this.schema.forEach(function (d) { defs[d.k] = d; });

    if (this.opts.prefilled) {
      /* write only the cells that changed, grouped into contiguous runs */
      const byCol = {};
      keys.forEach(function (k) { byCol[this._cols[k]] = k; }, this);
      const cols = Object.keys(byCol).map(Number).sort(function (a, b) { return a - b; });
      let i = 0;
      while (i < cols.length) {
        let j = i;
        while (j + 1 < cols.length && cols[j + 1] === cols[j] + 1) j++;
        const vals = [];
        for (let n = i; n <= j; n++) vals.push(this.writeValue(defs[byCol[cols[n]]], patch[byCol[cols[n]]]));
        sheet.getRange(rowNumber, cols[i] + 1, 1, vals.length).setValues([vals]);
        i = j + 1;
      }
      this.invalidate();
      return;
    }

    let min = Infinity;
    let max = -1;
    for (let i = 0; i < keys.length; i++) {
      const c = this._cols[keys[i]];
      if (c < min) min = c;
      if (c > max) max = c;
    }
    const range = sheet.getRange(rowNumber, min + 1, 1, max - min + 1);
    const values = range.getValues();
    for (let j = 0; j < keys.length; j++) {
      const key = keys[j];
      values[0][this._cols[key] - min] = this.writeValue(defs[key], patch[key]);
    }
    range.setValues(values);
    this.invalidate();
  }

  /* clear the cells the backend owns in one row (prefilled tabs keep their formulas) */
  clearRow(rowNumber) {
    const sheet = this.open();
    this.runs().forEach(function (run) {
      sheet.getRange(rowNumber, run[0] + 1, 1, run[1] - run[0] + 1).clearContent();
    });
    this.invalidate();
  }

  remove(rowNumber) {
    if (this.opts.prefilled) {
      this.clearRow(rowNumber);
      return;
    }
    this.open().deleteRow(rowNumber);
    this.invalidate();
  }

  clearData() {
    const sheet = this.open();
    const lastRow = sheet.getLastRow();
    const first = this.dataFirst();
    if (lastRow >= first) {
      if (this.opts.prefilled) {
        this.runs().forEach(function (run) {
          sheet.getRange(first, run[0] + 1, lastRow - first + 1, run[1] - run[0] + 1).clearContent();
        });
      } else {
        sheet.getRange(first, 1, lastRow - first + 1, this._headers.length).clearContent();
      }
    }
    this.invalidate();
  }

  /* replace every data row (used for reorder and restore).
     New values are written first, leftovers cleared afterwards,
     so an interruption can never leave the sheet empty. */
  replaceAll(objects) {
    const sheet = this.open();
    const first = this.dataFirst();
    const existing = Math.max(sheet.getLastRow() - first + 1, 0);
    const width = this._headers.length;

    if (this.opts.prefilled) {
      const capacity = this.capacityLast() - first + 1;
      if (objects.length > capacity) {
        fail("The \"" + this.name + "\" tab is full. Copy its last row down to add more rows.", "tab_full");
      }
      const total = Math.max(Math.min(existing, capacity), objects.length);
      if (!total) return;
      const runs = this.runs();
      for (let r = 0; r < runs.length; r++) {
        const run = runs[r];
        const block = [];
        for (let n = 0; n < total; n++) {
          const vals = [];
          for (let c = run[0]; c <= run[1]; c++) {
            const def = this._defAt(c);
            const obj = objects[n];
            vals.push(obj && obj[def.k] !== undefined ? this.writeValue(def, obj[def.k]) : "");
          }
          block.push(vals);
        }
        sheet.getRange(first, run[0] + 1, total, run[1] - run[0] + 1).setValues(block);
      }
      this.invalidate();
      return;
    }

    const rows = objects.map(function (obj) {
      const row = [];
      for (let i = 0; i < width; i++) row.push("");
      for (let s = 0; s < this.schema.length; s++) {
        const def = this.schema[s];
        if (obj[def.k] !== undefined) row[this._cols[def.k]] = this.writeValue(def, obj[def.k]);
      }
      return row;
    }, this);
    if (rows.length) {
      const needed = rows.length + first - 1;
      if (sheet.getMaxRows() < needed) sheet.insertRowsAfter(sheet.getMaxRows(), needed - sheet.getMaxRows());
      sheet.getRange(first, 1, rows.length, width).setValues(rows);
    }
    if (existing > rows.length) {
      sheet.getRange(rows.length + first, 1, existing - rows.length, width).clearContent();
    }
    this.invalidate();
  }

  /* keep only the newest n data rows (log tables) */
  trimTo(maxRows) {
    const sheet = this.open();
    const first = this.dataFirst();
    const lastRow = sheet.getLastRow();
    const extra = lastRow - first + 1 - maxRows;
    if (extra > 0) {
      sheet.deleteRows(first, extra);
      this.invalidate();
    }
  }
}

/* ---------------------------------------------------------
   The tables
--------------------------------------------------------- */
/* The Products tab of the business workbook has its header on row 4 and formulas to
   the right; an old plain Products tab has its header on row 1. Detect which one. */
function productsTblOptions() {
  return {
    capacity: 500,
    detect: function (sheet) {
      try {
        if (sheet.getLastRow() >= 4 && sheet.getLastColumn() >= 3) {
          const top = sheet.getRange(1, 1, 4, 1).getValues();
          const a4 = normHeader(top[3][0]);
          const a1 = normHeader(top[0][0]);
          if ((a4 === "productid" || a4 === "id") && a1 !== "id" && a1 !== "productid") {
            return { headerRow: 4, prefilled: true };
          }
        }
      } catch (error) { /* plain tab */ }
      return {};
    }
  };
}

const T = {
  orders: new Tbl("", SCHEMAS.orders, {
    first: true,
    isRow: function (o) { return !!(o.orderId || o.name || o.phone || o.products); }
  }),
  products: new Tbl(CONFIG.PRODUCTS_SHEET_NAME, SCHEMAS.products, productsTblOptions()),
  categories: new Tbl(CONFIG.CATEGORIES_SHEET_NAME, SCHEMAS.categories),
  settings: new Tbl(CONFIG.SETTINGS_SHEET_NAME, SCHEMAS.settings),
  content: new Tbl(SHEET_NAMES.content, SCHEMAS.content),
  contentHistory: new Tbl(SHEET_NAMES.contentHistory, SCHEMAS.contentHistory),
  orderHistory: new Tbl(SHEET_NAMES.orderHistory, SCHEMAS.orderHistory, {
    isRow: function (o) { return !!(o.orderId || o.time); }
  }),
  returns: new Tbl(SHEET_NAMES.returns, SCHEMAS.returns),
  inventoryLog: new Tbl(SHEET_NAMES.inventoryLog, SCHEMAS.inventoryLog, {
    isRow: function (o) { return !!(o.time || o.productId); }
  }),
  activity: new Tbl(SHEET_NAMES.activity, SCHEMAS.activity, {
    isRow: function (o) { return !!(o.time || o.action); }
  }),
  notifyLog: new Tbl(SHEET_NAMES.notifyLog, SCHEMAS.notifyLog, {
    isRow: function (o) { return !!(o.time || o.event); }
  }),
  admins: new Tbl(SHEET_NAMES.admins, SCHEMAS.admins),
  accounts: new Tbl(SHEET_NAMES.accounts, SCHEMAS.accounts),
  customerFlags: new Tbl(SHEET_NAMES.customerFlags, SCHEMAS.customerFlags),
  customerRisk: new Tbl(SHEET_NAMES.customerRisk, SCHEMAS.customerRisk),
  courierLog: new Tbl(SHEET_NAMES.courierLog, SCHEMAS.courierLog, {
    isRow: function (o) { return !!(o.time || o.event); }
  }),
  landingPages: new Tbl(SHEET_NAMES.landingPages, SCHEMAS.landingPages),
  courierAreas: new Tbl(SHEET_NAMES.courierAreas, SCHEMAS.courierAreas),
  bulkOrders: new Tbl(SHEET_NAMES.bulkOrders, SCHEMAS.bulkOrders, {
    isRow: function (o) { return !!(o.batchId || o.orderId); }
  }),
  coupons: new Tbl(SHEET_NAMES.coupons, SCHEMAS.coupons),
  banners: new Tbl(SHEET_NAMES.banners, SCHEMAS.banners),
  reviews: new Tbl(SHEET_NAMES.reviews, SCHEMAS.reviews),
  messages: new Tbl(SHEET_NAMES.messages, SCHEMAS.messages),
  customers: new Tbl(SHEET_NAMES.customers, SCHEMAS.customers),
  abandonedCarts: new Tbl(SHEET_NAMES.abandonedCarts, SCHEMAS.abandonedCarts),
  stockAlerts: new Tbl(SHEET_NAMES.stockAlerts, SCHEMAS.stockAlerts),
  backups: new Tbl(SHEET_NAMES.backups, SCHEMAS.backups),
  syncState: new Tbl(SHEET_NAMES.syncState, SCHEMAS.syncState),
  /* business tabs: header row 4, formulas live in the other columns */
  salesLog: new Tbl("Sales Log", SCHEMAS.salesLog, {
    headerRow: 4, prefilled: true, optional: true, capacity: 2000, keyKey: "product",
    isRow: function (o) { return !!(o.product || o.orderId || o.date); }
  }),
  batches: new Tbl("Batches", SCHEMAS.batches, {
    headerRow: 4, prefilled: true, optional: true, capacity: 200, keyKey: "batch"
  }),
  batchPlan: new Tbl("Batch Plan", SCHEMAS.batchPlan, {
    headerRow: 4, prefilled: true, optional: true, capacity: 500, keyKey: "product",
    isRow: function (o) { return !!o.product; }
  }),
  purchases: new Tbl("Purchases", SCHEMAS.purchases, {
    headerRow: 4, prefilled: true, optional: true, capacity: 500, keyKey: "product",
    isRow: function (o) { return !!o.product; }
  }),
  expenses: new Tbl("Expenses", SCHEMAS.expenses, {
    headerRow: 4, prefilled: true, optional: true, capacity: 1000, keyKey: "amount",
    isRow: function (o) { return o.amount !== 0 || !!o.description; },
    isEmptyKey: function (v) { return v === "" || v === null || v === undefined; }
  }),
  investments: new Tbl("Investments", SCHEMAS.investments, {
    headerRow: 4, prefilled: true, optional: true, capacity: 500, keyKey: "amount",
    isRow: function (o) { return o.amount !== 0 || !!o.partner; },
    isEmptyKey: function (v) { return v === "" || v === null || v === undefined; }
  })
};
/* =========================================================
   ADMIN AUTH  -  users, roles, signed tokens
========================================================= */

let _actor = null;   /* {id, username, name, role} for the current request */

function actorName() {
  return _actor ? (_actor.username || _actor.name || _actor.id) : "system";
}

function can(permission) {
  if (!_actor) return false;
  const list = PERMISSIONS[_actor.role] || [];
  return list.indexOf("*") !== -1 || list.indexOf(permission) !== -1;
}

function requirePerm(permission) {
  if (!can(permission)) {
    fail("You do not have permission to do this.", "forbidden");
  }
}

function permissionsFor(role) {
  const list = PERMISSIONS[role] || [];
  if (list.indexOf("*") !== -1) {
    const all = {};
    Object.keys(PERMISSIONS).forEach(function (r) {
      PERMISSIONS[r].forEach(function (p) { if (p !== "*") all[p] = 1; });
    });
    ["team.manage", "settings.secrets", "backups.restore", "backups.run", "orders.delete", "finance.edit"].forEach(function (p) { all[p] = 1; });
    return Object.keys(all);
  }
  return list.slice();
}

/* ---------------------------------------------------------
   ACTIVITY LOG
--------------------------------------------------------- */
function logActivity(action, target, details) {
  try {
    T.activity.append({
      time: nowStr(),
      actor: actorName(),
      role: _actor ? _actor.role : "",
      action: action,
      target: clip(target, 200),
      details: clip(typeof details === "string" ? details : JSON.stringify(details || ""), 1500)
    });
    if (T.activity.open().getLastRow() > 6000) T.activity.trimTo(5000);
  } catch (error) {
    console.error("activity log failed: " + error);
  }
}

/* ---------------------------------------------------------
   ADMIN USERS TABLE
--------------------------------------------------------- */
function adminPublic(user) {
  return {
    id: user.id,
    username: user.username,
    name: user.name,
    role: user.role,
    active: user.active,
    created: user.created,
    lastLogin: user.lastLogin
  };
}

function ensureOwner() {
  const rows = T.admins.readAll();
  if (rows.length) return;
  let hash = getProp(CONFIG.PASSWORD_PROPERTY);
  if (!hash) {
    let start = getProp(CONFIG.OWNER_START_PROPERTY);
    if (!start) {
      start = Utilities.getUuid().replace(/-/g, "").slice(0, 12);
      setProp(CONFIG.OWNER_START_PROPERTY, start);
      console.log("PearlSkino: first owner password (username: owner) = " + start + "  - log in and change it.");
    }
    hash = makePasswordHash(start);
  }
  T.admins.append({
    id: "u_owner",
    username: "owner",
    name: "Owner",
    role: "owner",
    hash: hash,
    active: true,
    sessionVersion: 1,
    mustChange: false,
    created: nowStr(),
    lastLogin: ""
  });
  bumpVersion("admins");
}

function adminDirectory() {
  return cached("admins", function () {
    ensureOwner();
    return T.admins.readAll().map(function (u) {
      return {
        id: u.id, username: u.username, name: u.name, role: u.role,
        active: u.active, sessionVersion: u.sessionVersion
      };
    });
  });
}

/* ---------------------------------------------------------
   TOKENS
--------------------------------------------------------- */
function issueAdminToken(user) {
  const exp = new Date().getTime() + CONFIG.SESSION_DAYS * 86400000;
  const payload = b64urlEncode(JSON.stringify({
    u: user.id, e: exp, v: user.sessionVersion || 1, j: uid("")
  }));
  return { token: "a." + payload + "." + sign("a." + payload), expiresAt: exp };
}

function readSignedToken(token, prefix) {
  const parts = str(token).split(".");
  if (parts.length !== 3 || parts[0] !== prefix) return null;
  const expected = sign(prefix + "." + parts[1]);
  if (!constantTimeEquals(expected, parts[2])) return null;
  try {
    const payload = JSON.parse(b64urlDecode(parts[1]));
    if (!payload || !payload.e || payload.e < new Date().getTime()) return null;
    return payload;
  } catch (error) {
    return null;
  }
}

function revokedMap() {
  return jsonOf(getProp("PS_REVOKED"), {}) || {};
}

function revokeJti(jti, expiresAt) {
  const map = revokedMap();
  const now = new Date().getTime();
  Object.keys(map).forEach(function (k) { if (map[k] < now) delete map[k]; });
  map[jti] = expiresAt;
  setProp("PS_REVOKED", JSON.stringify(map));
}

function authenticateAdmin(token) {
  const payload = readSignedToken(token, "a");
  if (!payload) return null;
  if (revokedMap()[payload.j]) return null;
  const directory = adminDirectory();
  for (let i = 0; i < directory.length; i++) {
    const u = directory[i];
    if (u.id === payload.u) {
      if (!u.active) return null;
      if (Number(u.sessionVersion || 1) !== Number(payload.v)) return null;
      return { id: u.id, username: u.username, name: u.name, role: u.role, jti: payload.j, exp: payload.e };
    }
  }
  return null;
}

function requireAdmin(token) {
  const user = authenticateAdmin(token);
  if (!user) fail("Authentication required.", "auth");
  _actor = user;
  return user;
}

/* ---------------------------------------------------------
   LOGIN / LOGOUT / PASSWORD
--------------------------------------------------------- */
function adminLogin(body) {
  const username = canonKey(body.username) || "owner";
  const password = String(body.password === undefined || body.password === null ? "" : body.password);
  if (!password) fail("Password is required.");
  /* only WRONG passwords count, so normal daily use can never lock the owner out */
  rateCheck("login:" + username, 8, "Too many login attempts. Please wait 10 minutes.");
  rateCheck("login:all", 60, "Too many login attempts. Please wait a few minutes.");

  ensureOwner();
  const user = T.admins.findBy("username", username, true);
  if (!user || !user.active || !checkPasswordHash(password, user.hash)) {
    rateHit("login:" + username, 600);
    rateHit("login:all", 600);
    fail("Invalid username or password.", "auth");
  }

  const patch = { lastLogin: nowStr() };
  if (isLegacyHash(user.hash) || hashRounds(user.hash) < CONFIG.PBKDF_ROUNDS) {
    patch.hash = makePasswordHash(password);
    deleteProp(CONFIG.PASSWORD_PROPERTY);
  }
  if (!user.sessionVersion) patch.sessionVersion = 1;
  T.admins.update(user._row, patch);
  rateReset("login:" + username);

  const issued = issueAdminToken({ id: user.id, sessionVersion: patch.sessionVersion || user.sessionVersion || 1 });
  _actor = { id: user.id, username: user.username, name: user.name, role: user.role };
  logActivity("login", user.username, "");

  return {
    success: true,
    authenticated: true,
    token: issued.token,
    expiresAt: issued.expiresAt,
    user: { id: user.id, username: user.username, name: user.name, role: user.role },
    permissions: permissionsFor(user.role),
    warnings: { defaultPassword: password === CONFIG.KNOWN_DEFAULT_PASSWORD }
  };
}

function adminLogout(token) {
  const user = authenticateAdmin(token);
  if (user) {
    revokeJti(user.jti, user.exp);
    _actor = user;
    logActivity("logout", user.username, "");
  }
  return { success: true, authenticated: false };
}

function adminSession() {
  const user = _actor;
  return {
    success: true,
    authenticated: true,
    user: { id: user.id, username: user.username, name: user.name, role: user.role },
    permissions: permissionsFor(user.role)
  };
}

function checkNewPassword(password, username) {
  const p = String(password || "");
  if (p.length < 8) fail("New password must be at least 8 characters.");
  if (p === CONFIG.KNOWN_DEFAULT_PASSWORD) fail("Please choose a different password than the default one.");
  if (username && p.toLowerCase() === String(username).toLowerCase()) fail("Password cannot be the same as the username.");
}

function adminChangePassword(body) {
  const current = String(body.currentPassword || "");
  const next = String(body.newPassword || "");
  if (!current) fail("Current password is required.");
  if (!next) fail("New password is required.");
  rateLimit("chpw:" + _actor.id, 8, 600);
  return withLock(function () {
    const user = T.admins.findBy("id", _actor.id);
    if (!user || !checkPasswordHash(current, user.hash)) fail("Current password is incorrect.");
    checkNewPassword(next, user.username);
    T.admins.update(user._row, {
      hash: makePasswordHash(next),
      sessionVersion: Number(user.sessionVersion || 1) + 1,
      mustChange: false
    });
    bumpVersion("admins");
    logActivity("password.change", user.username, "");
    return {
      success: true,
      authenticated: false,
      message: "Password changed. Please log in again."
    };
  });
}

/* ---------------------------------------------------------
   TEAM
--------------------------------------------------------- */
function teamList() {
  requirePerm("team.manage");
  ensureOwner();
  return { success: true, users: T.admins.readAll().map(adminPublic) };
}

function teamSave(body) {
  requirePerm("team.manage");
  const role = str(body.role);
  if (["owner", "manager", "staff"].indexOf(role) === -1) fail("Role must be owner, manager or staff.");
  const username = canonKey(body.username);
  if (!/^[a-z0-9._-]{3,30}$/.test(username)) fail("Username must be 3-30 letters, numbers, dot, dash or underscore.");
  const name = clip(body.name, 60) || username;

  return withLock(function () {
    ensureOwner();
    const rows = T.admins.readAll(true);
    const clash = rows.filter(function (u) { return u.username.toLowerCase() === username && u.id !== body.id; })[0];
    if (clash) fail("That username is already taken.");

    if (body.id) {
      const user = T.admins.findBy("id", body.id);
      if (!user) fail("User not found.", "not_found");
      const active = body.active === undefined ? user.active : boolOf(body.active, true);
      const owners = rows.filter(function (u) { return u.role === "owner" && u.active && u.id !== user.id; });
      if (user.role === "owner" && (role !== "owner" || !active) && owners.length === 0) {
        fail("There must always be at least one active owner.");
      }
      const patch = { username: username, name: name, role: role, active: active };
      if (!active || role !== user.role) patch.sessionVersion = Number(user.sessionVersion || 1) + 1;
      if (body.password) {
        checkNewPassword(body.password, username);
        patch.hash = makePasswordHash(String(body.password));
        patch.sessionVersion = Number(user.sessionVersion || 1) + 1;
        patch.mustChange = true;
      }
      T.admins.update(user._row, patch);
      bumpVersion("admins");
      logActivity("team.update", username, role + (active ? "" : " (deactivated)"));
      return { success: true, user: adminPublic(Object.assign({}, user, patch)) };
    }

    if (!body.password) fail("A starting password is required for a new user.");
    checkNewPassword(body.password, username);
    const record = {
      id: uid("u_"), username: username, name: name, role: role,
      hash: makePasswordHash(String(body.password)), active: true,
      sessionVersion: 1, mustChange: true, created: nowStr(), lastLogin: ""
    };
    T.admins.append(record);
    bumpVersion("admins");
    logActivity("team.create", username, role);
    return { success: true, user: adminPublic(record) };
  });
}

function teamLogoutAll(body) {
  requirePerm("team.manage");
  return withLock(function () {
    const user = T.admins.findBy("id", str(body.id));
    if (!user) fail("User not found.", "not_found");
    T.admins.update(user._row, { sessionVersion: Number(user.sessionVersion || 1) + 1 });
    bumpVersion("admins");
    logActivity("team.logoutAll", user.username, "");
    return { success: true };
  });
}

/* ---------------------------------------------------------
   CUSTOMER TOKENS
--------------------------------------------------------- */
function issueCustomerToken(account) {
  const exp = new Date().getTime() + CONFIG.CUSTOMER_SESSION_DAYS * 86400000;
  const payload = b64urlEncode(JSON.stringify({ a: account.id, e: exp, v: account.sessionVersion || 1 }));
  return { token: "c." + payload + "." + sign("c." + payload), expiresAt: exp };
}

function authenticateCustomer(token) {
  const payload = readSignedToken(token, "c");
  if (!payload) return null;
  const account = T.accounts.findBy("id", payload.a);
  if (!account || account.disabled) return null;
  if (Number(account.sessionVersion || 1) !== Number(payload.v)) return null;
  return account;
}

function requireCustomer(token) {
  const account = authenticateCustomer(token);
  if (!account) fail("Please log in to your account.", "auth");
  return account;
}
/* =========================================================
   STORE SETTINGS  (sheet "Store Settings": Setting | Value)
========================================================= */

let _settingsMemo = null;

function settingFromSheet(key, raw) {
  const def = SETTING_DEFS[key];
  switch (def.t) {
    case "bool": return boolOf(raw, def.def);
    case "num": return num(raw, def.def);
    case "json": return jsonOf(raw, def.def);
    case "phone": return raw === "" || raw === undefined ? def.def : normalizePhone(raw);
    default: return raw === undefined || raw === null ? def.def : str(raw);
  }
}

function getSettings() {
  if (_settingsMemo) return _settingsMemo;
  const stored = {};
  T.settings.readAll().forEach(function (row) {
    stored[row.key] = row.value;
  });
  const out = {};
  Object.keys(SETTING_DEFS).forEach(function (key) {
    const def = SETTING_DEFS[key];
    const has = Object.prototype.hasOwnProperty.call(stored, key);
    if (!has) {
      out[key] = def.def;
    } else if (def.t === "str" || def.t === "text") {
      out[key] = str(stored[key]);
    } else if (def.t === "phone") {
      out[key] = normalizePhone(stored[key]);
    } else if (stored[key] === "" || stored[key] === null) {
      out[key] = def.def;
    } else {
      out[key] = settingFromSheet(key, stored[key]);
    }
  });
  /* sections added in newer versions keep working with older saved values */
  out.homeSections = Object.assign({}, SETTING_DEFS.homeSections.def, out.homeSections || {});
  out.homeFlagSections = mergeFlagSections(out.homeFlagSections);
  /* legacy alias */
  out.whatsapp = out.whatsappNumber;
  _settingsMemo = out;
  return out;
}

function mergeFlagSections(value) {
  const def = SETTING_DEFS.homeFlagSections.def;
  const src = value && typeof value === "object" ? value : {};
  const out = {};
  Object.keys(def).forEach(function (k) {
    const one = src[k] && typeof src[k] === "object" ? src[k] : {};
    out[k] = {
      on: one.on === undefined ? def[k].on : boolOf(one.on, true),
      limit: Math.min(24, Math.max(1, Math.floor(num(one.limit, def[k].limit))))
    };
  });
  return out;
}

function initializeSettingsSheet() {
  const sheet = T.settings.open();
  const existing = {};
  T.settings.readAll(true).forEach(function (row) { existing[row.key] = true; });
  const rows = [];
  Object.keys(SETTING_DEFS).forEach(function (key) {
    if (!existing[key]) {
      const def = SETTING_DEFS[key];
      const value = def.t === "json" ? JSON.stringify(def.def) : String(def.def);
      rows.push([key, value]);
    }
  });
  if (rows.length) {
    const start = Math.max(sheet.getLastRow(), 1) + 1;
    sheet.getRange(start, 1, rows.length, 2).setValues(rows);
    T.settings.invalidate();
  }
  _settingsMemo = null;
  return rows.length;
}

function publicSettings() {
  return cached("settings", function () {
    const all = getSettings();
    const out = {};
    Object.keys(SETTING_DEFS).forEach(function (key) {
      if (SETTING_DEFS[key].pub) out[key] = all[key];
    });
    const number = normalizePhone(all.whatsappNumber || all.phone);
    out.whatsappNumber = number;
    out.whatsappUrl = buildWhatsAppUrl(number);
    out.phone = normalizePhone(all.phone);
    out.whatsapp = number;
    return out;
  });
}

/* ---------------------------------------------------------
   VALIDATE + SAVE
--------------------------------------------------------- */
const NOTIFY_CHANNELS = ["none", "callmebot", "telegram", "meta"];
const WA_MODES = ["off", "button", "auto"];

function cleanZones(value) {
  const list = listOf(value).slice(0, 20);
  const seen = {};
  return list.map(function (z) {
    const name = clip(z && z.name, 60);
    if (!name) return null;
    let id = slugify(z.id || name) || uid("z");
    while (seen[id]) id = id + "-2";
    seen[id] = true;
    return {
      id: id,
      name: name,
      charge: Math.max(0, taka(z.charge)),
      freeThreshold: Math.max(0, taka(z.freeThreshold)),
      areas: listOf(z.areas).map(function (a) { return clip(a, 40); }).filter(Boolean).slice(0, 60),
      note: clip(z.note, 120)
    };
  }).filter(Boolean);
}

function cleanSettingValue(key, value) {
  const def = SETTING_DEFS[key];
  switch (def.t) {
    case "bool": return boolOf(value, def.def);
    case "num": {
      const n = Math.max(0, num(value, def.def));
      if (key === "videoUploadMaxMb") return Math.min(CONFIG.VIDEO_HARD_MAX_MB, Math.max(1, n));
      return n;
    }
    case "phone": {
      const p = normalizePhone(value);
      if (p && !/^01[3-9]\d{8}$/.test(p) && !/^\+?\d{8,15}$/.test(p)) {
        fail("Phone number for \"" + key + "\" does not look right.");
      }
      return p;
    }
    case "json": {
      if (key === "deliveryZones") return cleanZones(typeof value === "string" ? jsonOf(value, []) : value);
      if (key === "homeSections") {
        const src = typeof value === "string" ? jsonOf(value, {}) : (value || {});
        const out = {};
        Object.keys(def.def).forEach(function (k) { out[k] = src[k] === undefined ? def.def[k] : boolOf(src[k], true); });
        return out;
      }
      if (key === "homeFlagSections") {
        return mergeFlagSections(typeof value === "string" ? jsonOf(value, {}) : value);
      }
      if (key === "waTemplates") {
        const src = typeof value === "string" ? jsonOf(value, {}) : (value || {});
        const out = {};
        CONFIG.ALLOWED_STATUSES.forEach(function (s) { out[s] = clip(src[s] === undefined ? def.def[s] : src[s], 600); });
        return out;
      }
      if (key === "customerNotifyStatuses") {
        const src = typeof value === "string" ? jsonOf(value, []) : listOf(value);
        return src.filter(function (s) { return CONFIG.ALLOWED_STATUSES.indexOf(s) !== -1; });
      }
      return typeof value === "string" ? jsonOf(value, def.def) : value;
    }
    case "text": return clip(value, 2000);
    default: {
      let s = clip(value, 500);
      if (/Url$/.test(key) && s && !isHttpUrl(s)) fail("\"" + key + "\" must start with http:// or https://");
      if (key === "siteUrl") s = s.replace(/\/+$/, "");
      if (key === "notifyChannel" && NOTIFY_CHANNELS.indexOf(s) === -1) fail("Unknown notification channel.");
      if (key === "customerWhatsappMode" && WA_MODES.indexOf(s) === -1) fail("Unknown WhatsApp mode.");
      if ((key === "email" || key === "notifyEmailTo") && s) {
        s.split(",").forEach(function (part) {
          if (!isEmail(part.trim())) fail("\"" + part.trim() + "\" is not a valid email address.");
        });
      }
      return s;
    }
  }
}

function updateSettings(patch) {
  requirePerm("settings.edit");
  if (!patch || typeof patch !== "object") fail("Settings are required.");
  return withLock(function () {
    const clean = {};
    Object.keys(patch).forEach(function (key) {
      if (!SETTING_DEFS[key]) return;
      clean[key] = cleanSettingValue(key, patch[key]);
    });
    const keys = Object.keys(clean);
    if (!keys.length) fail("No valid settings were sent.");

    const rows = T.settings.readAll(true);
    const byKey = {};
    rows.forEach(function (r) { byKey[r.key] = r; });
    const toAppend = [];
    keys.forEach(function (key) {
      const def = SETTING_DEFS[key];
      const value = def.t === "json" ? JSON.stringify(clean[key]) : String(clean[key]);
      if (byKey[key]) T.settings.update(byKey[key]._row, { value: value });
      else toAppend.push([key, value]);
    });
    if (toAppend.length) {
      const sheet = T.settings.open();
      const start = Math.max(sheet.getLastRow(), 1) + 1;
      sheet.getRange(start, 1, toAppend.length, 2).setValues(toAppend);
    }
    T.settings.invalidate();
    _settingsMemo = null;
    bumpVersion("settings");
    logActivity("settings.update", keys.slice(0, 8).join(","), { count: keys.length });
    return { success: true, settings: getSettings() };
  });
}

/* ---------------------------------------------------------
   SECRETS  (Script Properties only)
--------------------------------------------------------- */
const SECRET_PLAIN = ["META_WA_LANG", "META_WA_TEMPLATE_ADMIN", "META_WA_TEMPLATE_CUSTOMER", "META_WA_PHONE_ID", "TELEGRAM_CHAT_ID"];

function getSecret(key) {
  return getProp(key);
}

function secretStatus() {
  const out = {};
  SECRET_KEYS.forEach(function (key) {
    const v = getProp(key);
    if (SECRET_PLAIN.indexOf(key) !== -1) out[key] = { set: !!v, value: v };
    else out[key] = { set: !!v, hint: v ? "••••" + v.slice(-3) : "" };
  });
  return out;
}

function saveSecrets(body) {
  requirePerm("settings.secrets");
  const patch = body.secrets || {};
  const changed = [];
  Object.keys(patch).forEach(function (key) {
    if (SECRET_KEYS.indexOf(key) === -1) return;
    const value = patch[key];
    if (value === null || value === undefined) return;
    const text = String(value).trim();
    if (text === "") {
      deleteProp(key);
    } else {
      if (text.length > 600) fail("Value for " + key + " is too long.");
      setProp(key, text);
    }
    changed.push(key);
    if (key.indexOf("PATHAO_") === 0) cacheDelete("pathao_token");
  });
  logActivity("secrets.update", changed.join(","), "");
  return { success: true, secrets: secretStatus() };
}
/* =========================================================
   SITE CONTENT  -  every editable text on the storefront
   Sheet "Site Content":  Key | Value | Draft | Updated At | Updated By
   Visitors only ever see "Value".  Edits made in the admin's
   "view as visitor" mode go to "Draft" until you press Publish.
========================================================= */

const CONTENT_RESET = "__RESET__";

function validContentKey(key) {
  return /^[A-Za-z0-9][A-Za-z0-9_.\-]{0,90}$/.test(str(key));
}

function contentPublic() {
  return cached("content", function () {
    const out = {};
    T.content.readAll().forEach(function (row) {
      if (row.value !== "") out[row.key] = row.value;
    });
    return out;
  });
}

function contentAdminList() {
  requirePerm("content.edit");
  const rows = T.content.readAll(true).map(function (r) {
    return {
      key: r.key,
      value: r.value,
      draft: r.draft === "" ? null : r.draft,
      reset: r.draft === CONTENT_RESET,
      updatedAt: r.updatedAt,
      updatedBy: r.updatedBy
    };
  });
  return { success: true, items: rows };
}

function contentSaveDraft(body) {
  requirePerm("content.edit");
  const changes = body.changes || {};
  const keys = Object.keys(changes);
  if (!keys.length) fail("Nothing to save.");
  if (keys.length > 200) fail("Too many changes at once.");
  return withLock(function () {
    const byKey = {};
    T.content.readAll(true).forEach(function (r) { byKey[r.key] = r; });
    let saved = 0;
    keys.forEach(function (key) {
      if (!validContentKey(key)) return;
      const incoming = changes[key];
      let draft;
      if (incoming === null) {
        draft = CONTENT_RESET;
      } else {
        draft = String(incoming);
        if (draft.length > CONFIG.CONTENT_MAX_LEN) fail("Text for \"" + key + "\" is too long.");
      }
      const row = byKey[key];
      if (row) {
        /* same as what is live  ->  no draft needed */
        if ((draft === CONTENT_RESET && row.value === "") || draft === row.value) draft = "";
        T.content.update(row._row, { draft: draft, updatedAt: nowStr(), updatedBy: actorName() });
      } else if (draft !== "") {
        T.content.append({ key: key, value: "", draft: draft, updatedAt: nowStr(), updatedBy: actorName() });
      }
      saved++;
    });
    T.content.invalidate();
    return { success: true, saved: saved, drafts: countDrafts() };
  });
}

function countDrafts() {
  return T.content.readAll(true).filter(function (r) { return r.draft !== ""; }).length;
}

function contentPublish(body) {
  requirePerm("content.edit");
  const only = Array.isArray(body.keys) && body.keys.length ? body.keys : null;
  return withLock(function () {
    let published = 0;
    T.content.readAll(true).forEach(function (row) {
      if (row.draft === "") return;
      if (only && only.indexOf(row.key) === -1) return;
      const newValue = row.draft === CONTENT_RESET ? "" : row.draft;
      T.contentHistory.append({
        id: uid("h_"), time: nowStr(), key: row.key,
        oldValue: row.value, newValue: newValue, actor: actorName()
      });
      T.content.update(row._row, { value: newValue, draft: "", updatedAt: nowStr(), updatedBy: actorName() });
      published++;
    });
    T.content.invalidate();
    if (T.contentHistory.open().getLastRow() > 3000) T.contentHistory.trimTo(2500);
    if (published) {
      bumpVersion("content");
      logActivity("content.publish", published + " text(s)", "");
    }
    return { success: true, published: published, drafts: countDrafts() };
  });
}

function contentDiscard(body) {
  requirePerm("content.edit");
  const only = Array.isArray(body.keys) && body.keys.length ? body.keys : null;
  return withLock(function () {
    let discarded = 0;
    T.content.readAll(true).forEach(function (row) {
      if (row.draft === "") return;
      if (only && only.indexOf(row.key) === -1) return;
      T.content.update(row._row, { draft: "" });
      discarded++;
    });
    T.content.invalidate();
    return { success: true, discarded: discarded, drafts: countDrafts() };
  });
}

function contentHistoryList(body) {
  requirePerm("content.edit");
  const key = str(body.key);
  let rows = T.contentHistory.readAll(true);
  if (key) rows = rows.filter(function (r) { return r.key === key; });
  rows = rows.slice(-Math.min(num(body.limit, 60), 200)).reverse();
  return { success: true, items: rows.map(function (r) { return pickKeys(r, ["id", "time", "key", "oldValue", "newValue", "actor"]); }) };
}

function contentRevert(body) {
  requirePerm("content.edit");
  const entry = T.contentHistory.findBy("id", str(body.id));
  if (!entry) fail("History entry not found.", "not_found");
  return contentSaveDraft({ changes: (function () { const o = {}; o[entry.key] = entry.oldValue === "" ? null : entry.oldValue; return o; })() });
}

/* ---------------------------------------------------------
   BANNERS  (homepage slider)
--------------------------------------------------------- */
function bannerObject(row) {
  return {
    id: row.id, title: row.title, subtitle: row.subtitle, image: row.image,
    link: row.link, button: row.button, active: row.active, sort: row.sort,
    starts: row.starts, ends: row.ends
  };
}

function bannerLive(row, today) {
  if (!row.active) return false;
  if (row.starts && today < row.starts) return false;
  if (row.ends && today > row.ends) return false;
  return true;
}

function bannersPublic() {
  return cached("banners", function () {
    const today = todayStr();
    return T.banners.readAll()
      .filter(function (b) { return bannerLive(b, today); })
      .sort(function (a, b) { return a.sort - b.sort; })
      .map(function (b) { return pickKeys(b, ["id", "title", "subtitle", "image", "link", "button"]); });
  });
}

function bannersAdminList() {
  requirePerm("banners.manage");
  return {
    success: true,
    banners: T.banners.readAll(true).sort(function (a, b) { return a.sort - b.sort; }).map(bannerObject)
  };
}

function bannerSave(body) {
  requirePerm("banners.manage");
  const b = body.banner || {};
  const title = clip(b.title, 120);
  if (!title && !str(b.image)) fail("A banner needs a title or an image.");
  if (b.image && !isHttpUrl(b.image) && str(b.image).charAt(0) !== "/") fail("Banner image must be a web address.");
  const link = str(b.link);
  if (link && !safeUrl(link)) fail("Banner link must start with http(s):// or /");
  return withLock(function () {
    const rows = T.banners.readAll(true);
    const record = {
      title: title,
      subtitle: clip(b.subtitle, 300),
      image: clip(b.image, 800),
      link: clip(link, 500),
      button: clip(b.button, 40),
      active: boolOf(b.active, true),
      starts: clip(b.starts, 10),
      ends: clip(b.ends, 10)
    };
    let id = str(b.id);
    const existing = id ? T.banners.findBy("id", id) : null;
    if (existing) {
      T.banners.update(existing._row, record);
    } else {
      id = uid("bn_");
      const maxSort = rows.reduce(function (m, r) { return Math.max(m, r.sort); }, 0);
      T.banners.append(Object.assign({ id: id, sort: maxSort + 1 }, record));
    }
    bumpVersion("banners");
    logActivity(existing ? "banner.update" : "banner.create", id, title);
    return { success: true, id: id };
  });
}

function bannerDelete(body) {
  requirePerm("banners.manage");
  return withLock(function () {
    const row = T.banners.findBy("id", str(body.id));
    if (!row) fail("Banner not found.", "not_found");
    T.banners.remove(row._row);
    bumpVersion("banners");
    logActivity("banner.delete", row.id, row.title);
    return { success: true };
  });
}

function bannerReorder(body) {
  requirePerm("banners.manage");
  const ids = listOf(body.ids);
  return withLock(function () {
    ids.forEach(function (id, index) {
      const row = T.banners.findBy("id", str(id));
      if (row) T.banners.update(row._row, { sort: index + 1 });
    });
    T.banners.invalidate();
    bumpVersion("banners");
    return { success: true };
  });
}
/* =========================================================
   CATALOG  -  categories, products, one visibility layer
   Visibility:  visible | draft | hidden | deleted   (soft delete)
   A product is on the storefront only when
        product.visibility == visible
        AND its category is visible (or it has no category)
========================================================= */

const VISIBILITIES = ["visible", "draft", "hidden", "deleted"];
const PRODUCT_FLAGS = ["new", "trending", "featured", "deal"];

/* Product "Status" in the sheet can also carry the business stages (Idea, Shortlisted,
   Paused, Discontinued...). Only an explicit Active (or empty) status is sold. */
const INACTIVE_STATUSES = ["inactive", "idea", "shortlisted", "paused", "discontinued", "draft", "off"];
function isInactiveStatus(value) {
  return INACTIVE_STATUSES.indexOf(canonKey(value)) !== -1;
}

function normVisibility(value) {
  const v = canonKey(value);
  return VISIBILITIES.indexOf(v) !== -1 ? v : "visible";
}

/* ---------------------------------------------------------
   CATEGORIES
--------------------------------------------------------- */
function categoryObject(row) {
  return {
    id: row.id,
    name: row.name,
    visibility: normVisibility(row.visibility),
    sort: row.sort,
    blurb: row.blurb
  };
}

function nextCategorySort(rows) {
  return rows.reduce(function (m, r) { return Math.max(m, r.sort || 0); }, 0) + 1;
}

/* make sure every category used by a product exists in the Categories sheet */
function ensureCategoriesForProducts() {
  const products = T.products.readAll();
  const cats = T.categories.readAll();
  const known = {};
  cats.forEach(function (c) { known[canonKey(c.name)] = true; });
  const missing = [];
  products.forEach(function (p) {
    const key = canonKey(p.category);
    if (key && !known[key]) {
      known[key] = true;
      missing.push(titleCaseIfFlat(p.category));
    }
  });
  if (!missing.length) return;
  withLock(function () {
    let sort = nextCategorySort(T.categories.readAll(true));
    missing.forEach(function (name) {
      if (!T.categories.findBy("name", name, true)) {
        T.categories.append({ id: uid("c_"), name: name, visibility: "visible", sort: sort++ });
      }
    });
    bumpVersion("catalog");
  });
}

function categoryMap() {
  const map = {};
  T.categories.readAll().forEach(function (c) { map[canonKey(c.name)] = c; });
  return map;
}

function findCategory(name) {
  return T.categories.findBy("name", squash(name), true);
}

/* returns the canonical (stored) category, creating it if needed */
function resolveCategory(name, createIfMissing) {
  const clean = squash(name);
  if (!clean) return null;
  if (clean.length > 60) fail("Category name is too long (60 characters max).");
  const found = findCategory(clean);
  if (found) return found;
  if (!createIfMissing) return null;
  const record = {
    id: uid("c_"), name: titleCaseIfFlat(clean), visibility: "visible",
    sort: nextCategorySort(T.categories.readAll(true)), blurb: ""
  };
  T.categories.append(record);
  bumpVersion("catalog");
  return record;
}

function categoriesAdminList() {
  requirePerm("products.view");
  ensureCategoriesForProducts();
  const counts = {};
  T.products.readAll().forEach(function (p) {
    const key = canonKey(p.category);
    if (!counts[key]) counts[key] = { total: 0, visible: 0 };
    if (normVisibility(p.visibility) !== "deleted") counts[key].total++;
    if (normVisibility(p.visibility) === "visible") counts[key].visible++;
  });
  const items = T.categories.readAll(true)
    .sort(function (a, b) { return a.sort - b.sort; })
    .map(function (c) {
      const info = counts[canonKey(c.name)] || { total: 0, visible: 0 };
      const o = categoryObject(c);
      o.products = info.total;
      o.visibleProducts = info.visible;
      return o;
    });
  return { success: true, categories: items };
}

function categoryCreate(body) {
  requirePerm("products.edit");
  const name = squash(body.name);
  if (!name) fail("Category name is required.");
  if (name.length > 60) fail("Category name is too long (60 characters max).");
  return withLock(function () {
    const existing = findCategory(name);
    if (existing) {
      /* never create a duplicate - bring a deleted one back instead */
      if (normVisibility(existing.visibility) === "deleted") {
        T.categories.update(existing._row, { visibility: "visible" });
        bumpVersion("catalog");
        logActivity("category.restore", existing.name, "");
        return { success: true, category: categoryObject(Object.assign({}, existing, { visibility: "visible" })), existed: true, restored: true };
      }
      return { success: true, category: categoryObject(existing), existed: true };
    }
    const category = resolveCategory(name, true);
    logActivity("category.create", category.name, "");
    return { success: true, category: categoryObject(category), existed: false };
  });
}

function categoryUpdate(body) {
  requirePerm("products.edit");
  return withLock(function () {
    const row = T.categories.findBy("id", str(body.id));
    if (!row) fail("Category not found.", "not_found");
    const patch = {};
    if (body.name !== undefined) {
      const name = squash(body.name);
      if (!name) fail("Category name is required.");
      if (name.length > 60) fail("Category name is too long (60 characters max).");
      const clash = T.categories.readAll(true).filter(function (c) {
        return c.id !== row.id && canonKey(c.name) === canonKey(name);
      })[0];
      if (clash) fail("A category named \"" + clash.name + "\" already exists.");
      patch.name = name;
    }
    if (body.blurb !== undefined) patch.blurb = clip(body.blurb, 200);
    if (body.visibility !== undefined) {
      if (VISIBILITIES.indexOf(canonKey(body.visibility)) === -1) fail("Visibility must be visible, draft, hidden or deleted.");
      patch.visibility = canonKey(body.visibility);
    }
    if (body.sort !== undefined) patch.sort = num(body.sort, row.sort);
    T.categories.update(row._row, patch);

    /* renaming keeps products attached to the category */
    if (patch.name && patch.name !== row.name) {
      const key = canonKey(row.name);
      T.products.readAll(true).forEach(function (p) {
        if (canonKey(p.category) === key) T.products.update(p._row, { category: patch.name, updatedAt: nowStr() });
      });
    }
    bumpVersion("catalog");
    logActivity("category.update", row.name, patch);
    return { success: true, category: categoryObject(Object.assign({}, row, patch)) };
  });
}

function categoryReorder(body) {
  requirePerm("products.edit");
  return withLock(function () {
    listOf(body.ids).forEach(function (id, index) {
      const row = T.categories.findBy("id", str(id));
      if (row) T.categories.update(row._row, { sort: index + 1 });
    });
    T.categories.invalidate();
    bumpVersion("catalog");
    return { success: true };
  });
}

/* ---------------------------------------------------------
   PRODUCTS
--------------------------------------------------------- */
function splitTags(text) {
  const s = str(text);
  return s ? s.split("|").map(function (t) { return t.trim(); }).filter(Boolean) : [];
}

function productFromRow(row) {
  let images = listOf(row.images).map(str).filter(Boolean);
  if (!images.length && row.image) images = [row.image];
  const variants = listOf(row.variants).map(function (v) {
    return {
      id: str(v.id),
      label: str(v.label),
      sku: str(v.sku),
      price: v.price === undefined || v.price === null || v.price === "" ? null : num(v.price, 0),
      stock: Math.max(0, Math.floor(num(v.stock, 0))),
      image: str(v.image)
    };
  }).filter(function (v) { return v.id && v.label; });

  let stock = Math.max(0, Math.floor(num(row.stock, 0)));
  if (variants.length) {
    stock = variants.reduce(function (sum, v) { return sum + v.stock; }, 0);
  }

  return {
    id: str(row.id),
    name: str(row.name),
    brand: str(row.brand),
    category: str(row.category),
    subtitle: str(row.subtitle),
    tags: splitTags(row.tags),
    price: num(row.price, 0),
    oldPrice: row.oldPrice > 0 ? row.oldPrice : null,
    rating: num(row.rating, 0),
    reviews: num(row.reviews, 0),
    stock: stock,
    status: isInactiveStatus(row.status) ? "inactive" : "active",
    description: row.description,
    image: images[0] || str(row.image),
    images: images,
    alt: str(row.alt),
    notes: row.notes === "" ? null : row.notes,
    costPrice: num(row.costPrice, 0),
    supplierLink: str(row.supplierLink),
    supplierPrice: num(row.supplierPrice, 0),
    shipCat: str(row.shipCat),
    visibility: normVisibility(row.visibility),
    sku: str(row.sku),
    features: listOf(row.features).map(str).filter(Boolean),
    specs: listOf(row.specs).map(function (s) { return { k: str(s && s.k), v: str(s && s.v) }; }).filter(function (s) { return s.k; }),
    flags: listOf(row.flags).filter(function (f) { return PRODUCT_FLAGS.indexOf(f) !== -1; }),
    variantLabel: str(row.variantLabel),
    variants: variants,
    videos: cleanVideos(row.videos, true),
    lowStock: num(row.lowStock, 0),
    weightG: num(row.weightG, 0),
    targetMargin: num(row.targetMargin, 0),
    createdAt: str(row.createdAt),
    updatedAt: str(row.updatedAt)
  };
}

function publicProduct(p) {
  return {
    id: p.id, name: p.name, brand: p.brand, category: p.category, subtitle: p.subtitle,
    tags: p.tags, price: p.price, oldPrice: p.oldPrice, rating: p.rating, reviews: p.reviews,
    stock: p.stock, status: p.status, description: p.description, image: p.image,
    images: p.images, alt: p.alt, sku: p.sku, features: p.features, specs: p.specs,
    flags: p.flags, variantLabel: p.variantLabel, videos: p.videos,
    variants: p.variants.map(function (v) {
      return { id: v.id, label: v.label, price: v.price, stock: v.stock, image: v.image };
    })
  };
}

function productVisible(product, catMap) {
  if (product.visibility !== "visible") return false;
  const key = canonKey(product.category);
  if (!key) return true;
  const cat = catMap[key];
  if (!cat) return true;
  return normVisibility(cat.visibility) === "visible";
}

function allProducts() {
  return T.products.readAll().map(function (row) {
    const p = productFromRow(row);
    p._row = row._row;
    return p;
  });
}

function findProductRow(id) {
  return T.products.findBy("id", str(id));
}

function publicCatalog() {
  return cached("catalog", function () {
    ensureCategoriesForProducts();
    const cats = T.categories.readAll(true);
    const catMap = {};
    cats.forEach(function (c) { catMap[canonKey(c.name)] = c; });
    const products = allProducts()
      .filter(function (p) { return productVisible(p, catMap); })
      .map(publicProduct);
    const listed = {};
    products.forEach(function (p) {
      if (p.status === "inactive") return;
      const key = canonKey(p.category);
      listed[key] = (listed[key] || 0) + 1;
    });
    const categories = cats
      .filter(function (c) { return normVisibility(c.visibility) === "visible"; })
      .sort(function (a, b) { return a.sort - b.sort; })
      .map(function (c) {
        return { id: c.id, name: c.name, blurb: c.blurb, count: listed[canonKey(c.name)] || 0 };
      });
    return { products: products, categories: categories };
  });
}

/* ---------------------------------------------------------
   ADMIN LIST
--------------------------------------------------------- */
function productsAdminList() {
  requirePerm("products.view");
  ensureCategoriesForProducts();
  const finance = can("finance.view");
  const globalLow = num(getSettings().lowStockThreshold, 3);
  const products = allProducts().map(function (p) {
    const threshold = p.lowStock > 0 ? p.lowStock : globalLow;
    const out = Object.assign({}, p, { lowThreshold: threshold, isLow: p.stock <= threshold });
    delete out._row;
    if (!finance) { out.costPrice = 0; out.weightG = 0; out.targetMargin = 0; out.supplierLink = ""; out.supplierPrice = 0; out.shipCat = ""; }
    return out;
  });
  return {
    success: true,
    products: products,
    categories: T.categories.readAll(true).sort(function (a, b) { return a.sort - b.sort; }).map(categoryObject),
    lowStockThreshold: globalLow
  };
}

/* ---------------------------------------------------------
   SAVE ONE PRODUCT
--------------------------------------------------------- */
function cleanImageList(list) {
  return listOf(list).map(function (u) { return clip(u, 800); }).filter(function (u) {
    return u && (isHttpUrl(u) || u.charAt(0) === "/");
  }).slice(0, 10);
}

/* ---------------------------------------------------------
   VIDEOS  (YouTube / Facebook / Google Drive / direct file link)
   stored as  { kind, id, url, poster, title }
--------------------------------------------------------- */
const VIDEO_KINDS = ["youtube", "facebook", "drive", "file"];

function parseVideoLink(raw) {
  const url = str(raw);
  let m;
  m = /(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:[^#]*&)?v=|shorts\/|embed\/|live\/))([A-Za-z0-9_-]{11})/i.exec(url);
  if (m) return { kind: "youtube", id: m[1], url: "https://www.youtube.com/watch?v=" + m[1] };
  if (/^https?:\/\/(?:www\.|m\.|web\.)?(?:facebook\.com|fb\.watch)\//i.test(url) && /(video|reel|watch|fb\.watch)/i.test(url)) {
    return { kind: "facebook", id: "", url: url };
  }
  m = /drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:[^#]*&)?id=)([A-Za-z0-9_-]{5,})/i.exec(url);
  if (m) return { kind: "drive", id: m[1], url: "https://drive.google.com/file/d/" + m[1] + "/preview" };
  if (/^https?:\/\/[^\s]+\.(mp4|webm|m4v|mov)(\?[^\s]*)?$/i.test(url)) return { kind: "file", id: "", url: url };
  return null;
}

function cleanVideos(list, quiet) {
  const out = [];
  listOf(list).slice(0, 5).forEach(function (v) {
    if (!v) return;
    let item = null;
    if (VIDEO_KINDS.indexOf(str(v.kind)) !== -1 && (str(v.id) || str(v.url))) {
      /* already parsed (saved earlier) - re-check through the link parser */
      item = parseVideoLink(str(v.url)) || (v.kind === "drive" && /^[A-Za-z0-9_-]{5,}$/.test(str(v.id))
        ? { kind: "drive", id: str(v.id), url: "https://drive.google.com/file/d/" + str(v.id) + "/preview" }
        : (v.kind === "youtube" && /^[A-Za-z0-9_-]{11}$/.test(str(v.id))
          ? { kind: "youtube", id: str(v.id), url: "https://www.youtube.com/watch?v=" + str(v.id) } : null));
    } else if (str(v.url)) {
      item = parseVideoLink(str(v.url));
    }
    if (!item) {
      if (!quiet) fail("That video link is not supported. Use a YouTube, Facebook or Google Drive link, or a direct .mp4 / .webm link.");
      return;
    }
    const poster = clip(v.poster, 800);
    item.poster = poster && (isHttpUrl(poster) || poster.charAt(0) === "/") ? poster : "";
    item.title = clip(v.title, 80);
    out.push(item);
  });
  return out;
}

function cleanVariants(list) {
  const seen = {};
  return listOf(list).slice(0, 40).map(function (v) {
    const label = clip(v && v.label, 60);
    if (!label) return null;
    let id = str(v.id) || slugify(label) || uid("v");
    while (seen[id]) id += "-2";
    seen[id] = true;
    return {
      id: id,
      label: label,
      sku: clip(v.sku, 40),
      price: v.price === undefined || v.price === null || v.price === "" ? null : Math.max(0, taka(v.price)),
      stock: Math.max(0, Math.floor(num(v.stock, 0))),
      image: clip(v.image, 800)
    };
  }).filter(Boolean);
}

function buildProductRecord(input, existing) {
  const name = clip(input.name, 140);
  if (!name) fail("Product name is required.");
  const price = num(input.price, NaN);
  if (!isFinite(price) || price < 0) fail("Price must be a number (0 or more).");
  const oldPrice = input.oldPrice === null || input.oldPrice === undefined || input.oldPrice === "" ? 0 : num(input.oldPrice, 0);
  if (oldPrice < 0) fail("Old price cannot be negative.");

  const variants = cleanVariants(input.variants);
  let stock = Math.max(0, Math.floor(num(input.stock, 0)));
  if (variants.length) stock = variants.reduce(function (s, v) { return s + v.stock; }, 0);

  let images = cleanImageList(input.images);
  const primary = clip(input.image, 800);
  if (primary && (isHttpUrl(primary) || primary.charAt(0) === "/")) {
    images = [primary].concat(images.filter(function (u) { return u !== primary; }));
  }
  images = images.slice(0, 10);

  const finance = can("finance.view");
  let costPrice = existing ? num(existing.costPrice, 0) : 0;
  if (can("finance.view") && input.costPrice !== undefined && input.costPrice !== null && input.costPrice !== "") {
    costPrice = Math.max(0, num(input.costPrice, 0));
  }

  const tags = listOf(input.tags).map(function (t) { return clip(t, 40); }).filter(Boolean).slice(0, 20);
  const flags = listOf(input.flags).filter(function (f) { return PRODUCT_FLAGS.indexOf(f) !== -1; });

  return {
    name: name,
    brand: clip(input.brand, 80),
    subtitle: clip(input.subtitle, 160),
    tags: tags.join("|"),
    price: taka(price),
    oldPrice: oldPrice > 0 ? taka(oldPrice) : "",
    rating: Math.min(5, Math.max(0, num(input.rating, existing ? existing.rating : 0))),
    reviews: Math.max(0, Math.floor(num(input.reviews, existing ? existing.reviews : 0))),
    stock: stock,
    status: canonKey(input.status) === "inactive"
      ? (existing && isInactiveStatus(existing.status) ? str(existing.status) : "inactive")
      : "active",
    description: clip(input.description, 4000),
    image: images[0] || "",
    images: images,
    alt: clip(input.alt, 160),
    notes: clip(input.notes, 1000),
    costPrice: costPrice,
    sku: clip(input.sku, 40),
    features: listOf(input.features).map(function (f) { return clip(f, 200); }).filter(Boolean).slice(0, 20),
    specs: listOf(input.specs).map(function (s) { return { k: clip(s && s.k, 60), v: clip(s && s.v, 200) }; }).filter(function (s) { return s.k; }).slice(0, 25),
    flags: flags,
    variantLabel: variants.length ? (clip(input.variantLabel, 30) || "Option") : "",
    variants: variants,
    videos: cleanVideos(input.videos, false),
    lowStock: Math.max(0, Math.floor(num(input.lowStock, 0))),
    weightG: finance ? Math.max(0, num(input.weightG, existing ? existing.weightG : 0)) : (existing ? num(existing.weightG, 0) : 0),
    targetMargin: finance ? Math.min(95, Math.max(0, num(input.targetMargin, existing ? existing.targetMargin : 0))) : (existing ? num(existing.targetMargin, 0) : 0),
    supplierLink: finance ? clip(input.supplierLink === undefined && existing ? existing.supplierLink : input.supplierLink, 500) : (existing ? str(existing.supplierLink) : ""),
    supplierPrice: finance ? Math.max(0, num(input.supplierPrice, existing ? existing.supplierPrice : 0)) : (existing ? num(existing.supplierPrice, 0) : 0),
    shipCat: finance ? clip(input.shipCat === undefined && existing ? existing.shipCat : input.shipCat, 40) : (existing ? str(existing.shipCat) : "")
  };
}

function productSave(body) {
  requirePerm("products.edit");
  const input = body.product || {};
  return withLock(function () {
    let row = str(input.id) ? findProductRow(input.id) : null;
    if (str(input.id) && !row && body.mustExist) fail("Product not found.", "not_found");

    if (row && body.expectedUpdatedAt && row.updatedAt && row.updatedAt !== body.expectedUpdatedAt) {
      fail("This product was changed by someone else. Reload the list and try again.", "conflict");
    }

    const record = buildProductRecord(input, row);
    /* category: reuse the canonical one, create when new */
    const wantCategory = squash(input.category);
    if (wantCategory) {
      const cat = resolveCategory(wantCategory, true);
      record.category = cat.name;
    } else {
      record.category = "";
    }
    const visibility = input.visibility === undefined
      ? (row ? normVisibility(row.visibility) : "visible")
      : normVisibility(input.visibility);
    record.visibility = visibility;
    record.updatedAt = nowStr();

    let id;
    if (row) {
      id = row.id;
      const before = productFromRow(row);
      T.products.update(row._row, record);
      logStockChange(before, record, "Edited in admin");
      logActivity("product.update", id, record.name);
    } else {
      id = str(input.id) || ("ps-" + uid("").slice(0, 7));
      if (findProductRow(id)) fail("A product with this ID already exists.");
      record.id = id;
      record.createdAt = nowStr();
      T.products.append(record);
      if (record.stock > 0 || record.variants.length) {
        recordInventory({
          productId: id, product: record.name, variantId: "", change: record.stock,
          before: 0, after: record.stock, reason: "Product created", ref: ""
        });
      }
      logActivity("product.create", id, record.name);
    }
    bumpVersion("catalog");
    const saved = findProductRow(id);
    return { success: true, product: adminProductView(productFromRow(saved)) };
  });
}

function adminProductView(p) {
  const out = Object.assign({}, p);
  delete out._row;
  if (!can("finance.view")) { out.costPrice = 0; out.weightG = 0; out.targetMargin = 0; out.supplierLink = ""; out.supplierPrice = 0; out.shipCat = ""; }
  return out;
}

/* log a stock difference caused by editing a product */
function logStockChange(beforeProduct, record, reason) {
  const afterVariants = listOf(record.variants);
  if (beforeProduct.variants.length || afterVariants.length) {
    const beforeMap = {};
    beforeProduct.variants.forEach(function (v) { beforeMap[v.id] = v.stock; });
    afterVariants.forEach(function (v) {
      const was = beforeMap[v.id] === undefined ? 0 : beforeMap[v.id];
      if (was !== v.stock) {
        recordInventory({
          productId: beforeProduct.id, product: record.name, variantId: v.id,
          change: v.stock - was, before: was, after: v.stock, reason: reason, ref: ""
        });
      }
    });
    return;
  }
  if (beforeProduct.stock !== record.stock) {
    recordInventory({
      productId: beforeProduct.id, product: record.name, variantId: "",
      change: record.stock - beforeProduct.stock, before: beforeProduct.stock,
      after: record.stock, reason: reason, ref: ""
    });
  }
}

/* ---------------------------------------------------------
   VISIBILITY  (hide / unhide / delete / restore)
--------------------------------------------------------- */
function productSetVisibility(body) {
  requirePerm("products.edit");
  const ids = listOf(body.ids).concat(body.id ? [body.id] : []).map(str).filter(Boolean);
  const visibility = canonKey(body.visibility);
  if (VISIBILITIES.indexOf(visibility) === -1) fail("Visibility must be visible, draft, hidden or deleted.");
  if (!ids.length) fail("No products selected.");
  if (visibility === "deleted") requirePerm("products.delete");
  return withLock(function () {
    if (ids.length > 3 || visibility === "deleted") {
      snapshotCatalog("Before changing " + ids.length + " product(s) to " + visibility);
    }
    let changed = 0;
    ids.forEach(function (id) {
      const row = findProductRow(id);
      if (!row) return;
      if (normVisibility(row.visibility) === visibility) return;
      T.products.update(row._row, { visibility: visibility, updatedAt: nowStr() });
      changed++;
    });
    bumpVersion("catalog");
    logActivity("product." + visibility, ids.slice(0, 5).join(","), { count: changed });
    return { success: true, changed: changed };
  });
}

/* ---------------------------------------------------------
   BULK EDIT  (many products at once)
   ops: category | flagAdd | flagRemove | priceSet | pricePercent |
        status | visibility | lowStock
--------------------------------------------------------- */
function productBulk(body) {
  requirePerm("products.edit");
  const ids = listOf(body.ids).map(str).filter(Boolean).slice(0, 200);
  const op = str(body.op);
  const ops = ["category", "flagAdd", "flagRemove", "priceSet", "pricePercent", "status", "visibility", "lowStock"];
  if (!ids.length) fail("No products selected.");
  if (ops.indexOf(op) === -1) fail("Unknown bulk action.");
  const value = body.value;
  return withLock(function () {
    let category = null;
    if (op === "category") {
      if (!squash(value)) fail("Choose a category.");
      category = resolveCategory(value, true);
    }
    if (op === "flagAdd" || op === "flagRemove") {
      if (PRODUCT_FLAGS.indexOf(str(value)) === -1) fail("Unknown flag.");
    }
    if (op === "priceSet") {
      const n = num(value, NaN);
      if (!isFinite(n) || n < 0) fail("Enter a price (0 or more).");
    }
    let percent = 0;
    if (op === "pricePercent") {
      percent = num(value, NaN);
      if (!isFinite(percent) || percent === 0 || percent < -90 || percent > 300) fail("Enter a percent between -90 and 300 (not 0).");
    }
    if (op === "status" && ["active", "inactive"].indexOf(canonKey(value)) === -1) fail("Status must be active or inactive.");
    if (op === "visibility") {
      if (["visible", "draft", "hidden"].indexOf(canonKey(value)) === -1) fail("Use the delete button to delete products.");
    }
    if (op === "lowStock" && !isFinite(num(value, NaN))) fail("Enter a number.");

    snapshotCatalog("Before bulk edit (" + op + ") of " + ids.length + " product(s)");
    let changed = 0;
    ids.forEach(function (id) {
      const row = findProductRow(id);
      if (!row || normVisibility(row.visibility) === "deleted") return;
      const patch = { updatedAt: nowStr() };
      if (op === "category") patch.category = category.name;
      if (op === "flagAdd" || op === "flagRemove") {
        const flags = listOf(row.flags).filter(function (f) { return PRODUCT_FLAGS.indexOf(f) !== -1; });
        const has = flags.indexOf(str(value)) !== -1;
        if (op === "flagAdd" && !has) flags.push(str(value));
        if (op === "flagRemove" && has) flags.splice(flags.indexOf(str(value)), 1);
        patch.flags = flags;
      }
      if (op === "priceSet") patch.price = taka(num(value, 0));
      if (op === "pricePercent") {
        patch.price = Math.max(0, taka(row.price * (1 + percent / 100)));
        const variants = listOf(row.variants).map(function (v) {
          if (v && v.price !== null && v.price !== undefined && v.price !== "") {
            return Object.assign({}, v, { price: Math.max(0, taka(num(v.price, 0) * (1 + percent / 100))) });
          }
          return v;
        });
        if (variants.length) patch.variants = variants;
      }
      if (op === "status") patch.status = canonKey(value);
      if (op === "visibility") patch.visibility = canonKey(value);
      if (op === "lowStock") patch.lowStock = Math.max(0, Math.floor(num(value, 0)));
      T.products.update(row._row, patch);
      changed++;
    });
    bumpVersion("catalog");
    logActivity("product.bulk", op, { count: changed, value: str(value) });
    return { success: true, changed: changed };
  });
}

function productDeleteForever(body) {
  requirePerm("products.delete");
  const id = str(body.id);
  return withLock(function () {
    const row = findProductRow(id);
    if (!row) fail("Product not found.", "not_found");
    if (normVisibility(row.visibility) !== "deleted") fail("Move the product to Deleted first, then remove it permanently.");
    snapshotCatalog("Before permanently removing " + row.name);
    T.products.remove(row._row);
    bumpVersion("catalog");
    logActivity("product.purge", id, row.name);
    return { success: true };
  });
}

function productReorder(body) {
  requirePerm("products.edit");
  const ids = listOf(body.ids).map(str);
  return withLock(function () {
    const rows = T.products.readAll(true);
    const byId = {};
    rows.forEach(function (r) { byId[r.id] = r; });
    const ordered = [];
    const used = {};
    ids.forEach(function (id) {
      if (byId[id] && !used[id]) { ordered.push(byId[id]); used[id] = true; }
    });
    rows.forEach(function (r) { if (!used[r.id]) ordered.push(r); });
    T.products.replaceAll(ordered);
    bumpVersion("catalog");
    logActivity("product.reorder", "", { count: ordered.length });
    return { success: true };
  });
}

/* ---------------------------------------------------------
   CSV / BULK IMPORT   (client parses the CSV, sends rows)
--------------------------------------------------------- */
function productImport(body) {
  requirePerm("products.edit");
  const rows = listOf(body.rows);
  if (!rows.length) fail("The file has no rows.");
  if (rows.length > 500) fail("Please import at most 500 products at a time.");
  return withLock(function () {
    const before = T.products.readAll(true);
    snapshotCatalog("Before CSV import (" + rows.length + " rows, " + before.length + " products)");
    const byId = {};
    before.forEach(function (r) { byId[r.id] = r; });
    const errors = [];
    let created = 0;
    let updated = 0;
    const result = before.map(function (r) { return Object.assign({}, r); });
    const indexById = {};
    result.forEach(function (r, i) { indexById[r.id] = i; });

    rows.forEach(function (input, i) {
      const line = i + 2;
      try {
        const id = str(input.id);
        const existing = id ? byId[id] : null;
        /* blank cells in the CSV mean "leave as it is" */
        const given = {};
        Object.keys(input).forEach(function (k) {
          if (input[k] !== "" && input[k] !== null && input[k] !== undefined) given[k] = input[k];
        });
        const merged = Object.assign({}, existing ? productFromRow(existing) : {}, given);
        if (typeof given.tags === "string") merged.tags = splitTags(given.tags.replace(/,/g, "|"));
        if (typeof given.images === "string") merged.images = given.images.split("|").map(str).filter(Boolean);
        if (typeof given.features === "string") merged.features = given.features.split("|").map(str).filter(Boolean);
        const record = buildProductRecord(merged, existing);
        const wantCategory = squash(input.category !== undefined ? input.category : (existing ? existing.category : ""));
        record.category = wantCategory ? resolveCategory(wantCategory, true).name : "";
        record.visibility = input.visibility ? normVisibility(input.visibility) : (existing ? normVisibility(existing.visibility) : "visible");
        record.updatedAt = nowStr();
        if (existing) {
          result[indexById[id]] = Object.assign({}, existing, record);
          updated++;
        } else {
          record.id = id || ("ps-" + uid("").slice(0, 7));
          if (indexById[record.id] !== undefined) fail("Duplicate ID " + record.id);
          record.createdAt = nowStr();
          indexById[record.id] = result.length;
          result.push(record);
          created++;
          if (record.stock > 0) {
            recordInventory({
              productId: record.id, product: record.name, variantId: "", change: record.stock,
              before: 0, after: record.stock, reason: "CSV import", ref: ""
            });
          }
        }
      } catch (error) {
        errors.push({ line: line, name: str(input.name), error: error && error.message ? error.message : "Invalid row" });
      }
    });

    if (!body.dryRun && (created || updated)) {
      T.products.replaceAll(result);
      bumpVersion("catalog");
      logActivity("product.import", "", { created: created, updated: updated, errors: errors.length });
    }
    return { success: true, created: created, updated: updated, errors: errors, dryRun: !!body.dryRun };
  });
}

/* ---------------------------------------------------------
   RATINGS FROM APPROVED REVIEWS
--------------------------------------------------------- */
function recomputeProductRating(productId) {
  const row = findProductRow(productId);
  if (!row) return;
  const approved = T.reviews.filter(function (r) {
    return r.productId === str(productId) && r.status === "approved";
  });
  if (!approved.length) return;
  const sum = approved.reduce(function (s, r) { return s + r.rating; }, 0);
  T.products.update(row._row, {
    rating: Math.round((sum / approved.length) * 10) / 10,
    reviews: approved.length
  });
  bumpVersion("catalog");
}
/* =========================================================
   INVENTORY  -  stock changes, log, low stock, backups
========================================================= */

function recordInventory(entry) {
  try {
    T.inventoryLog.append({
      time: nowStr(),
      productId: entry.productId,
      product: clip(entry.product, 140),
      variantId: entry.variantId || "",
      change: entry.change,
      before: entry.before,
      after: entry.after,
      reason: clip(entry.reason, 160),
      ref: entry.ref || "",
      actor: actorName()
    });
    if (T.inventoryLog.open().getLastRow() > 9000) T.inventoryLog.trimTo(7500);
  } catch (error) {
    console.error("inventory log failed: " + error);
  }
  /* something that was sold out is available again -> tell the people waiting */
  try {
    if (entry.productId && Number(entry.before) <= 0 && Number(entry.after) > 0) {
      markRestocked(entry.productId, entry.variantId || "");
    }
  } catch (error) {
    console.error("restock check failed: " + error);
  }
}

/* change stock of one product/variant. Returns {before, after, threshold, crossedLow}. */
function changeStock(productId, variantId, delta, reason, ref) {
  const row = findProductRow(productId);
  if (!row) fail("Product not found.", "not_found");
  const p = productFromRow(row);
  const globalLow = num(getSettings().lowStockThreshold, 3);
  const threshold = p.lowStock > 0 ? p.lowStock : globalLow;
  let before;
  let after;

  if (p.variants.length) {
    const v = p.variants.filter(function (x) { return x.id === str(variantId); })[0];
    if (!v) fail("Please choose an option for \"" + p.name + "\".", "stock");
    before = v.stock;
    after = before + delta;
    if (after < 0) fail("Not enough stock for \"" + p.name + " - " + v.label + "\".", "stock");
    v.stock = after;
    const total = p.variants.reduce(function (s, x) { return s + x.stock; }, 0);
    T.products.update(row._row, { variants: p.variants, stock: total, updatedAt: nowStr() });
  } else {
    before = p.stock;
    after = before + delta;
    if (after < 0) fail("Not enough stock for \"" + p.name + "\".", "stock");
    T.products.update(row._row, { stock: after, updatedAt: nowStr() });
  }

  recordInventory({
    productId: p.id, product: p.name, variantId: str(variantId), change: delta,
    before: before, after: after, reason: reason, ref: ref
  });
  return {
    before: before,
    after: after,
    threshold: threshold,
    crossedLow: before > threshold && after <= threshold,
    name: p.name
  };
}

function stockAdjust(body) {
  requirePerm("inventory.adjust");
  const reason = clip(body.reason, 60);
  if (!reason) fail("Please give a reason for the stock change.");
  const mode = body.mode === "set" ? "set" : "delta";
  const amount = Math.floor(num(body.amount, NaN));
  if (!isFinite(amount)) fail("Enter a whole number.");
  return withLock(function () {
    const row = findProductRow(body.productId);
    if (!row) fail("Product not found.", "not_found");
    const p = productFromRow(row);
    let current = p.stock;
    if (p.variants.length) {
      const v = p.variants.filter(function (x) { return x.id === str(body.variantId); })[0];
      if (!v) fail("Choose which option to change.");
      current = v.stock;
    }
    const delta = mode === "set" ? amount - current : amount;
    if (delta === 0) return { success: true, unchanged: true };
    const note = clip(body.note, 120);
    const result = changeStock(p.id, body.variantId, delta, reason + (note ? ": " + note : ""), "");
    bumpVersion("catalog");
    logActivity("stock.adjust", p.id, { delta: delta, reason: reason });
    return { success: true, before: result.before, after: result.after };
  });
}

function inventoryLogList(body) {
  requirePerm("inventory.view");
  let rows = T.inventoryLog.readAll(true);
  const productId = str(body.productId);
  if (productId) rows = rows.filter(function (r) { return r.productId === productId; });
  const limit = Math.min(num(body.limit, 200), 1000);
  rows = rows.slice(-limit).reverse();
  return { success: true, items: rows.map(function (r) { return pickKeys(r, ["time", "productId", "product", "variantId", "change", "before", "after", "reason", "ref", "actor"]); }) };
}

function lowStockItems() {
  const globalLow = num(getSettings().lowStockThreshold, 3);
  const items = [];
  allProducts().forEach(function (p) {
    if (p.visibility === "deleted") return;
    const threshold = p.lowStock > 0 ? p.lowStock : globalLow;
    if (p.variants.length) {
      p.variants.forEach(function (v) {
        if (v.stock <= threshold) {
          items.push({ productId: p.id, name: p.name, variantId: v.id, variant: v.label, stock: v.stock, threshold: threshold, image: p.image, visibility: p.visibility });
        }
      });
    } else if (p.stock <= threshold) {
      items.push({ productId: p.id, name: p.name, variantId: "", variant: "", stock: p.stock, threshold: threshold, image: p.image, visibility: p.visibility });
    }
  });
  return items.sort(function (a, b) { return a.stock - b.stock; });
}

/* ---------------------------------------------------------
   CATALOG SNAPSHOTS  (undo / restore)
--------------------------------------------------------- */
const SNAPSHOT_KEEP = 15;
const SNAPSHOT_CHUNK = 40000;

function stripRow(row) {
  const out = Object.assign({}, row);
  delete out._row;
  return out;
}

function snapshotCatalog(reason) {
  const payload = JSON.stringify({
    products: T.products.readAll(true).map(stripRow),
    categories: T.categories.readAll(true).map(stripRow)
  });
  const id = uid("b_");
  const time = nowStr();
  const actor = actorName();
  let part = 0;
  for (let i = 0; i < payload.length; i += SNAPSHOT_CHUNK) {
    T.backups.append({
      id: id, part: part++, time: time, actor: actor,
      reason: clip(reason, 200), data: payload.slice(i, i + SNAPSHOT_CHUNK)
    });
  }
  pruneSnapshots();
  return id;
}

function pruneSnapshots() {
  const rows = T.backups.readAll(true);
  const order = [];
  rows.forEach(function (r) { if (order.indexOf(r.id) === -1) order.push(r.id); });
  if (order.length <= SNAPSHOT_KEEP) return;
  const drop = {};
  order.slice(0, order.length - SNAPSHOT_KEEP).forEach(function (id) { drop[id] = true; });
  const rowNumbers = rows.filter(function (r) { return drop[r.id]; }).map(function (r) { return r._row; });
  rowNumbers.sort(function (a, b) { return b - a; }).forEach(function (n) { T.backups.remove(n); });
}

function backupsList() {
  requirePerm("backups.view");
  const rows = T.backups.readAll(true);
  const map = {};
  const order = [];
  rows.forEach(function (r) {
    if (!map[r.id]) {
      map[r.id] = { id: r.id, time: r.time, actor: r.actor, reason: r.reason, parts: 0 };
      order.push(r.id);
    }
    map[r.id].parts++;
  });
  return {
    success: true,
    snapshots: order.map(function (id) { return map[id]; }).reverse(),
    lastFullBackup: getProp("PS_LAST_BACKUP"),
    lastFullBackupUrl: getProp("PS_LAST_BACKUP_URL")
  };
}

function backupCreate(body) {
  requirePerm("backups.view");
  return withLock(function () {
    const id = snapshotCatalog(clip(body.reason, 120) || "Manual snapshot");
    logActivity("backup.snapshot", id, "");
    return { success: true, id: id };
  });
}

function backupRestore(body) {
  requirePerm("backups.restore");
  const id = str(body.id);
  return withLock(function () {
    const parts = T.backups.readAll(true).filter(function (r) { return r.id === id; })
      .sort(function (a, b) { return a.part - b.part; });
    if (!parts.length) fail("Snapshot not found.", "not_found");
    const data = jsonOf(parts.map(function (p) { return p.data; }).join(""), null);
    if (!data || !Array.isArray(data.products)) fail("This snapshot is damaged.");
    snapshotCatalog("Before restoring " + id);
    T.products.replaceAll(data.products);
    T.categories.replaceAll(listOf(data.categories));
    bumpVersion("catalog");
    logActivity("backup.restore", id, { products: data.products.length });
    return { success: true, products: data.products.length };
  });
}

/* full copy of the whole spreadsheet into Drive */
function fullBackup() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const file = DriveApp.getFileById(ss.getId());
  const folders = DriveApp.getFoldersByName("PearlSkino Backups");
  const folder = folders.hasNext() ? folders.next() : DriveApp.createFolder("PearlSkino Backups");
  const copy = file.makeCopy("PearlSkino backup " + nowStr(), folder);
  setProp("PS_LAST_BACKUP", nowStr());
  setProp("PS_LAST_BACKUP_URL", copy.getUrl());
  /* copying a sheet that is linked to a Google Form also copies the Form.
     Those Form copies are useless, so they are trashed right away */
  trashFormOfCopy(copy);
  sweepStrayFormCopies(ss);
  /* keep only the newest few copies (CONFIG.BACKUP_KEEP). Older ones, and any
     stray "Copy of ... Form" files left in the folder, are trashed automatically */
  const all = [];
  const it = folder.getFiles();
  while (it.hasNext()) {
    const f = it.next();
    if (f.getMimeType() === MimeType.GOOGLE_FORMS) { f.setTrashed(true); continue; }
    all.push(f);
  }
  all.sort(function (a, b) { return b.getDateCreated().getTime() - a.getDateCreated().getTime(); });
  all.slice(Math.max(1, CONFIG.BACKUP_KEEP)).forEach(function (f) { f.setTrashed(true); });
  return copy.getUrl();
}

function trashFormOfCopy(copy) {
  try {
    const formUrl = SpreadsheetApp.openById(copy.getId()).getFormUrl();
    const match = formUrl && /\/d\/(?:e\/)?([\w-]+)/.exec(formUrl);
    if (match) DriveApp.getFileById(match[1]).setTrashed(true);
  } catch (error) {
    console.error("could not trash the form copy: " + error);
  }
}

/* Safety net: if Google was slow to link the copied Form, trashFormOfCopy finds nothing and
   the Form copy would stay in My Drive. This looks for forms called "Copy of <your form's name>"
   (also "Copy of Copy of ...") and trashes them. Your own form is never touched, and trashed
   files can still be restored from the Drive Trash for 30 days. */
function sweepStrayFormCopies(ss) {
  try {
    const url = typeof ss.getFormUrl === "function" ? ss.getFormUrl() : null;
    const match = url && /\/d\/(?:e\/)?([\w-]+)/.exec(url);
    if (!match) return;
    const originalId = match[1];
    const originalName = DriveApp.getFileById(originalId).getName();
    const pattern = new RegExp("^(Copy of )+" + originalName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$");
    const found = DriveApp.searchFiles("mimeType = 'application/vnd.google-apps.form' and title contains 'Copy of' and trashed = false");
    let trashed = 0;
    while (found.hasNext() && trashed < 60) {
      const f = found.next();
      if (f.getId() !== originalId && pattern.test(f.getName())) { f.setTrashed(true); trashed++; }
    }
  } catch (error) {
    console.error("could not sweep form copies: " + error);
  }
}

function backupFull() {
  requirePerm("backups.run");
  const url = fullBackup();
  logActivity("backup.full", "", "");
  return { success: true, url: url, time: getProp("PS_LAST_BACKUP") };
}

/* time-driven trigger entry point */
function dailyBackup() {
  resetRequestState();
  try {
    fullBackup();
    snapshotCatalog("Daily automatic snapshot");
  } catch (error) {
    console.error("daily backup failed: " + error);
  }
  try {
    lowStockDigest();
  } catch (error) {
    console.error("low stock digest failed: " + error);
  }
}

/* one short message a day listing everything that is low or sold out */
function lowStockDigest() {
  const settings = getSettings();
  if (!settings.notifyLowStockDigest || !settings.notifyOnLowStock) return;
  const items = lowStockItems().filter(function (i) { return i.visibility === "visible"; });
  if (!items.length) return;
  const lines = items.slice(0, 25).map(function (i) {
    return i.name + (i.variant ? " - " + i.variant : "") + ": " + (i.stock <= 0 ? "SOLD OUT" : i.stock + " left");
  });
  if (items.length > 25) lines.push("...and " + (items.length - 25) + " more");
  notifyAdminEvent("low_stock", "Daily stock check (" + items.length + ")", lines.join("\n"));
}

/* ---------------------------------------------------------
   IMAGE UPLOADS  (Google Drive)
--------------------------------------------------------- */
function sniffImage(bytes) {
  if (bytes.length > 12) {
    const b = bytes.map(function (x) { return x < 0 ? x + 256 : x; });
    if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47) return { mime: "image/png", ext: "png" };
    if (b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF) return { mime: "image/jpeg", ext: "jpg" };
    if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return { mime: "image/gif", ext: "gif" };
    if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return { mime: "image/webp", ext: "webp" };
  }
  return null;
}

function decodeImage(data) {
  const clean = String(data || "").replace(/^data:[^;]+;base64,/, "");
  if (!clean) fail("No image data provided.");
  if (clean.length > 8000000) fail("Image is too large. Please use a smaller photo.");
  let bytes;
  try {
    bytes = Utilities.base64Decode(clean);
  } catch (error) {
    fail("The image could not be read.");
  }
  const kind = sniffImage(bytes);
  if (!kind) fail("Only PNG, JPG, WEBP or GIF images are allowed.");
  return { bytes: bytes, kind: kind };
}

function slugifyFileName(value) {
  const text = String(value || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").trim();
  return text.replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50) || "product-image";
}

function driveFolder(name) {
  const folders = DriveApp.getFoldersByName(name);
  return folders.hasNext() ? folders.next() : DriveApp.createFolder(name);
}

function trashFilesByName(folder, fileName) {
  const files = folder.getFilesByName(fileName);
  while (files.hasNext()) files.next().setTrashed(true);
}

function uploadProductImage(body) {
  requirePerm("products.edit");
  const image = decodeImage(body.image);
  const fileName = slugifyFileName(body.productName) + "-" + new Date().getTime().toString(36) + "." + image.kind.ext;
  const blob = Utilities.newBlob(image.bytes, image.kind.mime, fileName);
  const file = driveFolder("PearlSkino Product Images").createFile(blob);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  const fileId = file.getId();
  logActivity("image.upload", fileName, "");
  return {
    success: true,
    url: "https://lh3.googleusercontent.com/d/" + fileId + "=w2000",
    fileId: fileId,
    fileName: fileName
  };
}

function uploadLogo(body) {
  requirePerm("settings.edit");
  const image = decodeImage(body.image);
  const fileName = "PearlSkino-BD-Logo." + image.kind.ext;
  const blob = Utilities.newBlob(image.bytes, image.kind.mime, fileName);
  const folder = driveFolder("PearlSkino Brand Assets");
  trashFilesByName(folder, fileName);
  const file = folder.createFile(blob);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  const fileId = file.getId();
  const url = file.getDownloadUrl();
  updateSettings({ logoUrl: url, logoFileId: fileId, logoFileName: fileName });
  logActivity("logo.upload", fileName, "");
  return { success: true, url: url, fileId: fileId, fileName: fileName };
}

/* public: the logo as base64 text.  Only the saved logo file can be fetched. */
function logoProxy(id) {
  const settings = getSettings();
  const wanted = str(id);
  const body = wanted && wanted === settings.logoFileId
    ? Utilities.base64Encode(DriveApp.getFileById(wanted).getBlob().getBytes())
    : "";
  return ContentService.createTextOutput(body).setMimeType(ContentService.MimeType.TEXT);
}
/* =========================================================
   MEDIA  -  product videos and customer review photos (Google Drive)
========================================================= */

/* first bytes only, so a 10 MB video is never copied around */
function sniffVideo(bytes) {
  if (!bytes || bytes.length < 16) return null;
  const b = [];
  for (let i = 0; i < 16; i++) b.push(bytes[i] < 0 ? bytes[i] + 256 : bytes[i]);
  if (b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70) {
    const brand = String.fromCharCode(b[8], b[9], b[10], b[11]);
    if (brand === "qt  ") return { mime: "video/quicktime", ext: "mov" };
    return { mime: "video/mp4", ext: "mp4" };
  }
  if (b[0] === 0x1A && b[1] === 0x45 && b[2] === 0xDF && b[3] === 0xA3) return { mime: "video/webm", ext: "webm" };
  return null;
}

function videoLimitMb() {
  const wanted = num(getSettings().videoUploadMaxMb, 10);
  return Math.min(CONFIG.VIDEO_HARD_MAX_MB, Math.max(1, wanted));
}

function uploadProductVideo(body) {
  requirePerm("products.edit");
  const limitMb = videoLimitMb();
  const clean = String(body.video || "").replace(/^data:[^;]+;base64,/, "");
  if (!clean) fail("No video data provided.");
  if (clean.length > Math.ceil(limitMb * 1048576 * 4 / 3) + 200) {
    fail("This video is too large. The limit is " + limitMb + " MB - use a shorter clip, or paste a YouTube / Facebook link instead.");
  }
  let bytes;
  try {
    bytes = Utilities.base64Decode(clean);
  } catch (error) {
    fail("The video could not be read.");
  }
  if (bytes.length > limitMb * 1048576) {
    fail("This video is too large. The limit is " + limitMb + " MB - use a shorter clip, or paste a YouTube / Facebook link instead.");
  }
  const kind = sniffVideo(bytes);
  if (!kind) fail("Only MP4, MOV or WEBM videos are allowed.");
  const fileName = slugifyFileName(body.productName || "product") + "-video-" + new Date().getTime().toString(36) + "." + kind.ext;
  const blob = Utilities.newBlob(bytes, kind.mime, fileName);
  const file = driveFolder("PearlSkino Product Videos").createFile(blob);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  const fileId = file.getId();
  logActivity("video.upload", fileName, Math.round(bytes.length / 1024) + " KB");
  return {
    success: true,
    video: { kind: "drive", id: fileId, url: "https://drive.google.com/file/d/" + fileId + "/preview", poster: "", title: "" },
    fileId: fileId,
    fileName: fileName
  };
}

/* ---------------------------------------------------------
   REVIEW PHOTOS  (small photos, compressed by the browser first)
--------------------------------------------------------- */
function saveReviewPhotos(photos, productName) {
  const list = listOf(photos).slice(0, CONFIG.REVIEW_PHOTO_MAX);
  const urls = [];
  list.forEach(function (data) {
    const clean = String(data || "").replace(/^data:[^;]+;base64,/, "");
    if (!clean) return;
    if (clean.length > Math.ceil(CONFIG.REVIEW_PHOTO_MAX_KB * 1024 * 4 / 3) + 200) {
      fail("One of your photos is too large. Please choose a smaller photo.");
    }
    let bytes;
    try {
      bytes = Utilities.base64Decode(clean);
    } catch (error) {
      fail("One of your photos could not be read.");
    }
    const kind = sniffImage(bytes);
    if (!kind || kind.ext === "gif") fail("Photos must be PNG, JPG or WEBP.");
    const fileName = "review-" + slugifyFileName(productName) + "-" + new Date().getTime().toString(36) + urls.length + "." + kind.ext;
    const file = driveFolder("PearlSkino Review Photos").createFile(Utilities.newBlob(bytes, kind.mime, fileName));
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    urls.push("https://lh3.googleusercontent.com/d/" + file.getId() + "=w1200");
  });
  return urls;
}

function trashReviewPhotos(urls) {
  listOf(urls).forEach(function (url) {
    const m = /\/d\/([A-Za-z0-9_-]+)/.exec(str(url));
    if (!m) return;
    try { DriveApp.getFileById(m[1]).setTrashed(true); } catch (error) { /* already gone */ }
  });
}
/* =========================================================
   FINANCE  -  runs on the tabs of the PearlSkino Business
   Manager workbook:  Settings, Products, Batches, Batch Plan,
   Purchases, Sales Log, Expenses, Investments.

   The sheet has its own formulas for these. This file reads and
   writes the SAME cells, and calculates with the SAME rules, so
   the admin panel and the sheet always show the same numbers.
   A missing shipping figure always counts as 0.
========================================================= */

const PURCHASE_STATUSES = ["planned", "ordered", "received", "cancelled"];
const EXPENSE_CATEGORIES = ["Ads (Facebook/Instagram)", "Transport", "Photo / Content", "Packaging", "Tools & Equipment", "Software / Subscriptions", "Return / Damage loss", "Other"];
const MONEY_CAP = 100000000;
const SIMPLE_METHOD_FALLBACK = "Simple (price + intl only)";

function r2(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function moneyIn(value, label) {
  const n = num(value, 0);
  if (n < 0) fail(label + " cannot be negative.");
  if (n > MONEY_CAP) fail(label + " is too large.");
  return r2(n);
}

/* the price that gives the wanted margin, rounded UP to the next 10 */
function priceForMargin(costPerPiece, marginPercent) {
  const m = Math.min(95, Math.max(0, num(marginPercent, CONFIG.TARGET_MARGIN_DEFAULT))) / 100;
  if (!(costPerPiece > 0)) return 0;
  return Math.ceil(costPerPiece / (1 - m) / 10) * 10;
}

/* ---------------------------------------------------------
   Business settings  (the workbook's Settings tab)
--------------------------------------------------------- */
const BIZ_DEFAULT_RULES = {
  Delivered: { sale: 1, stock: 1, cogs: 1 },
  Pending: { sale: 1, stock: 1, cogs: 1 },
  Returned: { sale: 0, stock: 0, cogs: 0 },
  Cancelled: { sale: 0, stock: 0, cogs: 0 },
  "Damaged/Lost": { sale: 0, stock: 1, cogs: 1 },
  "Free/Gift": { sale: 0, stock: 1, cogs: 1 }
};

let _bizCache = null;

function bizSettings(force) {
  if (_bizCache && !force) return _bizCache;
  const out = {
    present: false, bizName: "", target: 0.3, defReorder: 3, packCost: 0,
    feePct: 0, discPct: 0, cnFee: 0, bdPerKg: 0, wtBuffer: 0,
    rates: {}, pays: {}, rules: {}, simpleLabel: SIMPLE_METHOD_FALLBACK, partners: [], channels: []
  };
  Object.keys(BIZ_DEFAULT_RULES).forEach(function (k) { out.rules[k] = BIZ_DEFAULT_RULES[k]; });
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("Settings");
  if (!sheet || sheet.getLastRow() < 14) {
    _bizCache = out;
    return out;
  }
  out.present = true;
  const v = sheet.getRange(1, 1, 50, 15).getValues();
  const cell = function (r, c) { return v[r - 1][c - 1]; };
  out.bizName = str(cell(4, 2));
  out.target = num(cell(5, 2), 0.3);
  out.defReorder = num(cell(6, 2), 3);
  out.packCost = num(cell(7, 2), 0);
  out.feePct = num(cell(10, 2), 0);
  out.discPct = num(cell(11, 2), 0);
  out.cnFee = num(cell(12, 2), 0);
  out.bdPerKg = num(cell(13, 2), 0);
  out.wtBuffer = num(cell(14, 2), 0);
  for (let r = 18; r <= 27; r++) {
    const name = str(cell(r, 1));
    if (name) out.rates[canonKey(name)] = num(cell(r, 2), 0);
  }
  for (let r = 31; r <= 40; r++) {
    const name = str(cell(r, 1));
    if (name) out.pays[canonKey(name)] = num(cell(r, 2), 0);
  }
  for (let r = 44; r <= 49; r++) {
    const name = str(cell(r, 1));
    if (name) out.rules[name] = { sale: num(cell(r, 2), 0), stock: num(cell(r, 3), 0), cogs: num(cell(r, 4), 0) };
  }
  if (str(cell(5, 12))) out.simpleLabel = str(cell(5, 12));
  for (let r = 4; r <= 23; r++) {
    if (str(cell(r, 13))) out.partners.push(str(cell(r, 13)));
    if (str(cell(r, 7))) out.channels.push(str(cell(r, 7)));
  }
  _bizCache = out;
  return out;
}

function rateFor(biz, category) {
  const k = canonKey(category);
  return k && biz.rates[k] !== undefined ? biz.rates[k] : 0;
}

/* ---------------------------------------------------------
   Product labels used in the sheet dropdowns:  "Name | ID"
--------------------------------------------------------- */
function productLabel(p) {
  return str(p.name).replace(/\|/g, "/") + " | " + str(p.id);
}

function productMapById() {
  const map = {};
  T.products.readAll().forEach(function (r) { map[r.id] = r; });
  return map;
}

function idFromLabel(label, byId) {
  const text = str(label);
  if (!text) return "";
  const parts = text.split(" | ").map(function (x) { return x.trim(); });
  const last = parts[parts.length - 1];
  if (byId && !byId[last] && parts.length > 1 && byId[parts[0]]) return parts[0];
  return last;
}

/* ---------------------------------------------------------
   Cost model - the same rules as the sheet formulas
--------------------------------------------------------- */
function estLanded(product, biz) {
  /* Products!N : supplier price x (1+fee) x (1-discount) + weight x (1+buffer)/1000 x (rate + BD courier) */
  if (!product) return 0;
  return num(product.supplierPrice, 0) * (1 + biz.feePct) * (1 - biz.discPct) +
    num(product.weightG, 0) * (1 + biz.wtBuffer) / 1000 * (rateFor(biz, product.shipCat) + biz.bdPerKg);
}

/* one Batch Plan line: every estimated figure (Batch Plan G..AA) */
function planEstimate(line, product, batch, biz) {
  const qty = num(line.qty, 0);
  const full = !(batch && str(batch.method) !== "" && str(batch.method) === biz.simpleLabel);
  const unit = num(line.unitPrice, 0) > 0 ? num(line.unitPrice, 0) : num(product && product.supplierPrice, 0);
  const weight = num(line.weightG, 0) > 0 ? num(line.weightG, 0) : num(product && product.weightG, 0);
  const rate = num(line.ratePerKg, 0) > 0 ? num(line.ratePerKg, 0) : rateFor(biz, product && product.shipCat);
  const item = unit * qty * (full ? 1 + biz.feePct : 1);
  const discount = full ? item * biz.discPct : 0;
  const grams = qty * weight * (full ? 1 + biz.wtBuffer : 1);
  const intl = grams / 1000 * rate;
  const cn = full ? biz.cnFee : 0;
  const bd = full ? grams / 1000 * biz.bdPerKg : 0;
  const total = item - discount + intl + cn + bd;
  const sell = num(line.sellPrice, 0) > 0 ? num(line.sellPrice, 0) : num(product && product.price, 0);
  return {
    qty: qty, full: full, unit: unit, weight: weight, rate: rate, sell: sell,
    item: item, discount: discount, grams: grams, intl: intl, cn: cn, bd: bd,
    shipping: intl + cn + bd, total: total, perPiece: qty > 0 ? total / qty : 0
  };
}

/* the figures one purchase has: estimated (plan) and actual (receipt) */
function purchaseCalc(est, receipt, targetPercent) {
  const qty = Math.max(1, Math.floor(est.qty || (receipt && receipt.qtyReceived) || 1));
  const sell = est.sell;
  function block(item, shipping, discount, perQtyBase) {
    const total = item + shipping - discount;
    const per = total / perQtyBase;
    const profitPer = sell - per;
    return {
      item: item, shipping: shipping, discount: discount, total: total, perPiece: per,
      profitPerPiece: profitPer, profit: profitPer * qty,
      margin: sell > 0 ? (profitPer / sell) * 100 : 0,
      roi: per > 0 ? (profitPer / per) * 100 : 0
    };
  }
  const e = block(est.item, est.shipping, est.discount, qty);
  const hasActual = !!(receipt && num(receipt.productCost, 0) > 0);
  let a = null;
  if (hasActual) {
    const base = num(receipt.qtyReceived, 0) > 0 ? num(receipt.qtyReceived, 0) : qty;
    a = block(
      num(receipt.productCost, 0),
      num(receipt.cnCourier, 0) + num(receipt.intlShipping, 0) + num(receipt.bdCourier, 0),
      num(receipt.discount, 0), base);
    if (base !== qty) {
      /* profit for the pieces really received */
      a.profit = (sell - a.perPiece) * base;
    }
  }
  const eff = hasActual ? a : e;
  function pack(b) {
    return {
      item: r2(b.item), shipping: r2(b.shipping), discount: r2(b.discount), total: r2(b.total), perPiece: r2(b.perPiece),
      profit: r2(b.profit), margin: r2(b.margin), roi: r2(b.roi)
    };
  }
  return {
    qty: qty,
    hasActual: hasActual,
    weightKg: r2(est.grams / 1000),
    expectedSales: r2(sell * qty),
    est: pack(e),
    act: hasActual ? pack(a) : null,
    diff: hasActual ? {
      item: r2(a.item - e.item), shipping: r2(a.shipping - e.shipping), discount: r2(a.discount - e.discount),
      total: r2(a.total - e.total), perPiece: r2(a.perPiece - e.perPiece),
      profit: r2(a.profit - e.profit), margin: r2(a.margin - e.margin), roi: r2(a.roi - e.roi),
      overrunPct: e.total > 0 ? r2(((a.total - e.total) / e.total) * 100) : 0
    } : null,
    cost: { total: r2(eff.total), perPiece: r2(eff.perPiece), shipping: r2(eff.shipping), item: r2(eff.item), discount: r2(eff.discount) },
    profit: r2(eff.profit),
    profitPerPiece: r2(eff.profitPerPiece),
    margin: r2(eff.margin),
    roi: r2(eff.roi),
    targetPrice: priceForMargin(eff.perPiece, targetPercent)
  };
}

/* ---------------------------------------------------------
   Ids for rows that have no Record ID yet (typed straight in the sheet)
--------------------------------------------------------- */
function rowId(row, prefix) {
  return str(row.recId) || (prefix + row._row);
}

function findRowById(table, id, prefix) {
  const want = str(id);
  if (!want) return null;
  return table.find(function (r) { return rowId(r, prefix) === want; });
}

/* ---------------------------------------------------------
   Everything the Finance page needs, in ONE read
--------------------------------------------------------- */
function financeBundle() {
  const biz = bizSettings();
  const products = productMapById();
  const batches = {};
  T.batches.readAll().forEach(function (b) { batches[b.batch] = b; });
  const plans = T.batchPlan.readAll();
  const receipts = T.purchases.readAll();
  return { biz: biz, products: products, batches: batches, plans: plans, receipts: receipts };
}

function purchaseViews(bundle) {
  const biz = bundle.biz;
  const used = {};
  const views = [];

  function receiptsFor(plan) {
    const id = rowId(plan, "pl");
    const pid = idFromLabel(plan.product, bundle.products);
    const mine = bundle.receipts.filter(function (r) {
      if (used[r._row]) return false;
      if (str(r.planRef)) return str(r.planRef) === id;
      return str(r.batch) === str(plan.batch) && idFromLabel(r.product, bundle.products) === pid;
    });
    mine.forEach(function (r) { used[r._row] = true; });
    return mine;
  }

  bundle.plans.forEach(function (plan) {
    const pid = idFromLabel(plan.product, bundle.products);
    const product = bundle.products[pid] || null;
    const batch = bundle.batches[plan.batch] || null;
    const mine = receiptsFor(plan);
    /* a plan line with several receipt rows: add them up */
    const receipt = mine.length ? mine.reduce(function (s, r) {
      return {
        qtyReceived: s.qtyReceived + num(r.qtyReceived, 0), productCost: s.productCost + num(r.productCost, 0),
        cnCourier: s.cnCourier + num(r.cnCourier, 0), intlShipping: s.intlShipping + num(r.intlShipping, 0),
        bdCourier: s.bdCourier + num(r.bdCourier, 0), discount: s.discount + num(r.discount, 0),
        paid: s.paid + num(r.paid, 0), weightKg: s.weightKg + num(r.weightKg, 0), _rows: s._rows.concat([r._row])
      };
    }, { qtyReceived: 0, productCost: 0, cnCourier: 0, intlShipping: 0, bdCourier: 0, discount: 0, paid: 0, weightKg: 0, _rows: [] }) : null;
    const est = planEstimate(plan, product, batch, biz);
    const targetPct = (product && num(product.targetMargin, 0)) || biz.target * 100;
    const calc = purchaseCalc(est, receipt, targetPct);
    let status = canonKey(plan.lineStatus);
    if (PURCHASE_STATUSES.indexOf(status) === -1) status = receipt && receipt.qtyReceived > 0 ? "received" : "planned";
    const total = calc.hasActual ? calc.act.total : calc.est.total;
    const paid = receipt ? receipt.paid : 0;
    views.push({
      id: rowId(plan, "pl"),
      date: batch ? (str(batch.orderDate) || "") : "",
      batch: str(plan.batch),
      supplier: batch ? str(batch.supplier) : "",
      productId: pid, product: product ? str(product.name) : str(plan.product),
      qty: calc.qty, sellPrice: est.sell,
      unitCost: num(plan.unitPrice, 0), weightG: num(plan.weightG, 0), ratePerKg: num(plan.ratePerKg, 0),
      unitActual: receipt && receipt.productCost > 0 ? r2(receipt.productCost / Math.max(1, receipt.qtyReceived || calc.qty)) : 0,
      shippingActual: receipt ? r2(receipt.cnCourier + receipt.intlShipping + receipt.bdCourier) : 0,
      discountActual: receipt ? r2(receipt.discount) : 0,
      qtyReceived: receipt ? receipt.qtyReceived : 0,
      paid: r2(paid), due: r2(Math.max(0, total - paid)),
      status: status, notes: str(plan.notes), calc: calc, fromSheetRow: plan._row
    });
  });

  /* receipts typed in the sheet with no plan line */
  bundle.receipts.forEach(function (r) {
    if (used[r._row]) return;
    const pid = idFromLabel(r.product, bundle.products);
    const product = bundle.products[pid] || null;
    const qty = Math.max(1, num(r.qtyReceived, 1));
    const est = { qty: qty, sell: num(product && product.price, 0), item: num(r.productCost, 0), shipping: num(r.cnCourier, 0) + num(r.intlShipping, 0) + num(r.bdCourier, 0), discount: num(r.discount, 0), grams: num(r.weightKg, 0) * 1000 };
    const calc = purchaseCalc(est, r, (product && num(product.targetMargin, 0)) || biz.target * 100);
    const total = calc.hasActual ? calc.act.total : calc.est.total;
    views.push({
      id: "pr" + r._row, date: str(r.date), batch: str(r.batch), supplier: "",
      productId: pid, product: product ? str(product.name) : str(r.product),
      qty: qty, sellPrice: est.sell, unitCost: 0, weightG: 0, ratePerKg: 0,
      unitActual: r.productCost > 0 ? r2(r.productCost / qty) : 0,
      shippingActual: r2(est.shipping), discountActual: r2(est.discount), qtyReceived: num(r.qtyReceived, 0),
      paid: num(r.paid, 0), due: r2(Math.max(0, total - num(r.paid, 0))),
      status: num(r.qtyReceived, 0) > 0 ? "received" : "ordered", notes: str(r.notes), calc: calc, receiptOnly: true
    });
  });
  return views;
}

/* actual average landed cost per piece for one product (Products!P) */
function actualAvgCost(productId, receipts, byId) {
  let qty = 0;
  let total = 0;
  receipts.forEach(function (r) {
    if (idFromLabel(r.product, byId) !== productId) return;
    qty += num(r.qtyReceived, 0);
    total += num(r.productCost, 0) + num(r.cnCourier, 0) + num(r.intlShipping, 0) + num(r.bdCourier, 0) - num(r.discount, 0);
  });
  return qty > 0 ? total / qty : null;
}

/* keep the shop's "Cost Price" equal to the real landed cost once goods have arrived */
function recomputeProductCosts() {
  if (!T.purchases.exists()) return 0;
  const byId = productMapById();
  const receipts = T.purchases.readAll(true);
  const ids = {};
  receipts.forEach(function (r) {
    const id = idFromLabel(r.product, byId);
    if (id && byId[id]) ids[id] = true;
  });
  let changed = 0;
  Object.keys(ids).forEach(function (id) {
    const avg = actualAvgCost(id, receipts, byId);
    if (avg === null) return;
    const rounded = r2(avg);
    if (Math.abs(num(byId[id].costPrice, 0) - rounded) > 0.004) {
      T.products.update(byId[id]._row, { costPrice: rounded });
      changed++;
    }
  });
  if (changed) bumpVersion("catalog");
  return changed;
}

/* ---------------------------------------------------------
   Sales (the Sales Log tab) - same rules as its formulas
--------------------------------------------------------- */
function saleCalc(rows, bizArg, productsArg, receiptsArg) {
  const biz = bizArg || bizSettings();
  const byId = productsArg || productMapById();
  const receipts = receiptsArg || (T.purchases.exists() ? T.purchases.readAll() : []);
  const unitCostCache = {};
  function unitCost(pid) {
    if (!pid) return 0;
    if (unitCostCache[pid] !== undefined) return unitCostCache[pid];
    const avg = actualAvgCost(pid, receipts, byId);
    const cp = byId[pid] ? num(byId[pid].costPrice, 0) : 0;
    unitCostCache[pid] = avg !== null ? avg : (cp > 0 ? cp : estLanded(byId[pid], biz));
    return unitCostCache[pid];
  }
  const seenOrder = {};
  return rows.map(function (r) {
    const status = str(r.status) || "Delivered";
    const rule = biz.rules[status] || { sale: 0, stock: 0, cogs: 0 };
    const pid = idFromLabel(r.product, byId);
    const qty = num(r.qty, 0);
    const revenue = rule.sale * (qty * num(r.unitPrice, 0) - num(r.discount, 0) + num(r.delivCharged, 0));
    const cogs = qty * unitCost(pid) * rule.cogs;
    const fee = revenue * (biz.pays[canonKey(r.payMethod)] || 0);
    let packaging = 0;
    if (rule.sale === 1) {
      const oid = str(r.orderId);
      if (!oid) packaging = biz.packCost;
      else if (!seenOrder[oid]) packaging = biz.packCost;
    }
    if (str(r.orderId)) seenOrder[str(r.orderId)] = true;
    const net = revenue - cogs - fee - packaging - num(r.delivCost, 0);
    return {
      row: r, status: status, productId: pid, revenue: revenue, cogs: cogs, fee: fee, packaging: packaging,
      delivery: num(r.delivCost, 0), net: net, sold: qty * rule.sale, stockOut: qty * rule.stock, rule: rule
    };
  });
}

function salesSummary(calcs, expenses, periodFrom, periodTo) {
  function inPeriod(c) {
    const d = str(c.row.date);
    if (!d) return !periodFrom && !periodTo;
    if (periodFrom && d < periodFrom) return false;
    if (periodTo && d > periodTo) return false;
    return true;
  }
  const list = calcs.filter(inPeriod);
  const exp = expenses.filter(function (e) {
    const d = str(e.date);
    if (!d) return !periodFrom && !periodTo;
    if (periodFrom && d < periodFrom) return false;
    if (periodTo && d > periodTo) return false;
    return true;
  });
  const t = { revenue: 0, cogs: 0, fees: 0, packaging: 0, delivery: 0, expenses: 0, units: 0, pending: 0, orders: 0 };
  const channels = {};
  const products = {};
  const orderIds = {};
  list.forEach(function (c) {
    t.revenue += c.revenue; t.cogs += c.cogs; t.fees += c.fee; t.packaging += c.packaging; t.delivery += c.delivery;
    t.units += c.sold;
    if (c.status === "Pending") t.pending += c.revenue;
    if (c.rule.sale === 1 && str(c.row.orderId)) orderIds[str(c.row.orderId)] = true;
    const ch = str(c.row.channel) || "(no channel)";
    const e = channels[ch] || (channels[ch] = { channel: ch, revenue: 0, units: 0, net: 0 });
    e.revenue += c.revenue; e.units += c.sold; e.net += c.net;
    if (c.productId) {
      const p = products[c.productId] || (products[c.productId] = { productId: c.productId, name: str(c.row.product).split(" | ")[0], units: 0, revenue: 0, net: 0 });
      p.units += c.sold; p.revenue += c.revenue; p.net += c.net;
    }
  });
  exp.forEach(function (e) { t.expenses += num(e.amount, 0); });
  t.orders = Object.keys(orderIds).length;
  const gross = t.revenue - t.cogs;
  const net = gross - t.fees - t.packaging - t.delivery - t.expenses;
  Object.keys(t).forEach(function (k) { t[k] = r2(t[k]); });
  return {
    revenue: t.revenue, cogs: t.cogs, grossProfit: r2(gross), fees: t.fees, packaging: t.packaging,
    delivery: t.delivery, expenses: t.expenses, netProfit: r2(net), units: t.units, orders: t.orders,
    pendingCash: t.pending, margin: t.revenue > 0 ? r2((net / t.revenue) * 100) : 0,
    byChannel: Object.keys(channels).map(function (k) { const e = channels[k]; return { channel: e.channel, revenue: r2(e.revenue), units: e.units, net: r2(e.net) }; })
      .sort(function (a, b) { return b.revenue - a.revenue; }),
    topProducts: Object.keys(products).map(function (k) { const e = products[k]; return { productId: e.productId, name: e.name, units: e.units, revenue: r2(e.revenue), net: r2(e.net) }; })
      .sort(function (a, b) { return b.net - a.net; }).slice(0, 8)
  };
}

/* ---------------------------------------------------------
   Read everything the Finance page needs in ONE call
--------------------------------------------------------- */
function financeReady() {
  return T.salesLog.exists() && T.batchPlan.exists() && T.purchases.exists() && T.expenses.exists() && T.investments.exists() && T.batches.exists();
}

function financeData(body) {
  requirePerm("finance.view");
  if (!financeReady()) {
    return { success: true, ready: false, message: "The Business Manager tabs (Sales Log, Batches, Batch Plan, Purchases, Expenses, Investments) are not in this spreadsheet yet.",
      purchases: [], expenses: [], investments: [], summary: null, categories: EXPENSE_CATEGORIES, targetMarginDefault: CONFIG.TARGET_MARGIN_DEFAULT, canEdit: can("finance.edit") };
  }
  /* bring the Sales Log up to date with the store orders before reading it */
  try { bizSyncIfDirty(); } catch (error) { logError("bizSync", error); }

  const bundle = financeBundle();
  const purchases = purchaseViews(bundle).sort(function (a, b) {
    return str(b.date).localeCompare(str(a.date)) || str(b.batch).localeCompare(str(a.batch));
  });
  const expenses = T.expenses.readAll(true).map(function (r) {
    return { id: rowId(r, "ex"), date: r.date, category: r.category, description: r.description, amount: num(r.amount, 0), notes: r.notes, batch: r.batch, paidFrom: r.paidFrom };
  }).sort(function (a, b) { return str(b.date).localeCompare(str(a.date)); });
  const investments = T.investments.readAll(true).map(function (r) {
    return { id: rowId(r, "in"), date: r.date, partner: r.partner, kind: canonKey(r.kind) === "withdrawal" ? "withdrawal" : "investment", amount: num(r.amount, 0), notes: r.notes };
  }).sort(function (a, b) { return str(b.date).localeCompare(str(a.date)); });
  const summary = financeSummary(purchases, expenses, investments, bundle);
  return {
    success: true,
    ready: true,
    purchases: purchases,
    expenses: expenses,
    investments: investments,
    summary: summary,
    categories: bundle.biz.present ? expenseCategories() : EXPENSE_CATEGORIES,
    batches: Object.keys(bundle.batches),
    partners: bundle.biz.partners,
    targetMarginDefault: Math.round(bundle.biz.target * 100) || CONFIG.TARGET_MARGIN_DEFAULT,
    canEdit: can("finance.edit")
  };
}

function expenseCategories() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("Settings");
  if (!sheet) return EXPENSE_CATEGORIES;
  const vals = sheet.getRange(4, 11, 20, 1).getValues().map(function (r) { return str(r[0]); }).filter(Boolean);
  return vals.length ? vals : EXPENSE_CATEGORIES;
}

function financeSummary(purchases, expenses, investments, bundle) {
  const live = purchases.filter(function (p) { return p.status === "ordered" || p.status === "received"; });
  const planned = purchases.filter(function (p) { return p.status === "planned"; });

  const partners = {};
  let invested = 0;
  investments.forEach(function (i) {
    const name = i.partner || "Unnamed";
    /* "Rafi", "rafi" and " RAFI " are the same partner */
    const key = name.trim().toLowerCase();
    const entry = partners[key] || (partners[key] = { partner: name.trim(), invested: 0, withdrawn: 0 });
    if (i.kind === "withdrawal") { entry.withdrawn += i.amount; invested -= i.amount; }
    else { entry.invested += i.amount; invested += i.amount; }
  });
  const partnerList = Object.keys(partners).map(function (k) {
    const e = partners[k];
    return { partner: e.partner, invested: r2(e.invested), withdrawn: r2(e.withdrawn), net: r2(e.invested - e.withdrawn) };
  });
  const netTotal = partnerList.reduce(function (s, e) { return s + e.net; }, 0);
  partnerList.forEach(function (e) { e.share = netTotal > 0 ? r2((e.net / netTotal) * 100) : 0; });

  function totals(list) {
    const t = { lines: list.length, units: 0, productCost: 0, shipping: 0, discount: 0, total: 0, weightKg: 0, expectedSales: 0, expectedProfit: 0, paid: 0, due: 0 };
    list.forEach(function (p) {
      t.units += p.calc.qty;
      t.productCost += p.calc.cost.item;
      t.shipping += p.calc.cost.shipping;
      t.discount += p.calc.cost.discount;
      t.total += p.calc.cost.total;
      t.weightKg += p.calc.weightKg;
      t.expectedSales += p.calc.expectedSales;
      t.expectedProfit += p.calc.profit;
      t.paid += p.paid;
      t.due += p.due;
    });
    Object.keys(t).forEach(function (k) { t[k] = r2(t[k]); });
    t.margin = t.expectedSales > 0 ? r2((t.expectedProfit / t.expectedSales) * 100) : 0;
    t.roi = t.total > 0 ? r2((t.expectedProfit / t.total) * 100) : 0;
    t.shippingPct = t.total > 0 ? r2((t.shipping / t.total) * 100) : 0;
    t.shippingPerKg = t.weightKg > 0 ? r2(t.shipping / t.weightKg) : 0;
    return t;
  }

  /* estimated vs actual, only for lines that already have the real receipt */
  const withActual = live.filter(function (p) { return p.calc.hasActual; });
  const compare = {
    lines: withActual.length,
    estimatedTotal: r2(withActual.reduce(function (s, p) { return s + p.calc.est.total; }, 0)),
    actualTotal: r2(withActual.reduce(function (s, p) { return s + p.calc.act.total; }, 0)),
    estimatedProfit: r2(withActual.reduce(function (s, p) { return s + p.calc.est.profit; }, 0)),
    actualProfit: r2(withActual.reduce(function (s, p) { return s + p.calc.act.profit; }, 0))
  };
  compare.extraCost = r2(compare.actualTotal - compare.estimatedTotal);
  compare.profitChange = r2(compare.actualProfit - compare.estimatedProfit);

  function best(list, pick, highest) {
    if (!list.length) return null;
    let chosen = list[0];
    list.forEach(function (p) {
      if (highest ? pick(p) > pick(chosen) : pick(p) < pick(chosen)) chosen = p;
    });
    return { product: chosen.product, batch: chosen.batch, value: r2(pick(chosen)) };
  }

  const expenseTotal = r2(expenses.reduce(function (s, e) { return s + e.amount; }, 0));
  const byCategory = {};
  expenses.forEach(function (e) { byCategory[e.category || "Other"] = (byCategory[e.category || "Other"] || 0) + e.amount; });
  const purchaseTotals = totals(live);
  const expectedNet = r2(purchaseTotals.expectedProfit - expenseTotal);

  /* real sales */
  const salesRows = T.salesLog.readAll();
  const calcs = saleCalc(salesRows, bundle.biz, bundle.products, bundle.receipts);
  const monthStart = todayStr().slice(0, 8) + "01";
  const allTime = salesSummary(calcs, expenses.map(function (e) { return { date: e.date, amount: e.amount }; }), "", "");
  const thisMonth = salesSummary(calcs, expenses.map(function (e) { return { date: e.date, amount: e.amount }; }), monthStart, "");
  partnerList.forEach(function (e) {
    e.profitShare = r2(allTime.netProfit * (e.share / 100));
    e.netWithProfit = r2(e.net + e.profitShare);
  });

  /* stock on hand */
  const stock = { pieces: 0, valueCost: 0, valueSell: 0 };
  Object.keys(bundle.products).forEach(function (id) {
    const p = bundle.products[id];
    const pieces = Math.max(0, num(p.stock, 0));
    const cost = num(p.costPrice, 0) || estLanded(p, bundle.biz);
    stock.pieces += pieces;
    stock.valueCost += pieces * cost;
    stock.valueSell += pieces * num(p.price, 0);
  });
  stock.valueCost = r2(stock.valueCost); stock.valueSell = r2(stock.valueSell);

  /* estimated cash: delivered sales only, like the sheet's Dashboard */
  const deliveredRevenue = calcs.filter(function (c) { return c.status === "Delivered"; }).reduce(function (s, c) { return s + c.revenue - c.fee; }, 0);
  const deliveryPaid = calcs.reduce(function (s, c) { return s + c.delivery; }, 0);
  const paidSuppliers = bundle.receipts.reduce(function (s, r) { return s + num(r.paid, 0); }, 0);
  const cash = r2(invested + deliveredRevenue - deliveryPaid - paidSuppliers - expenseTotal);

  partnerList.forEach(function () { /* order kept */ });

  return {
    investment: { total: r2(invested), partners: partnerList },
    purchases: purchaseTotals,
    planned: totals(planned),
    compare: compare,
    expenses: { total: expenseTotal, byCategory: Object.keys(byCategory).map(function (k) { return { category: k, amount: r2(byCategory[k]) }; }) },
    sales: { allTime: allTime, thisMonth: thisMonth },
    stock: stock,
    highlights: {
      highestProfit: best(live, function (p) { return p.calc.profit; }, true),
      highestMargin: best(live, function (p) { return p.calc.margin; }, true),
      lowestMargin: best(live, function (p) { return p.calc.margin; }, false),
      heaviest: best(live, function (p) { return p.calc.weightKg; }, true),
      biggestOverrun: best(withActual, function (p) { return p.calc.diff.overrunPct; }, true)
    },
    net: {
      expectedProfit: purchaseTotals.expectedProfit,
      expenses: expenseTotal,
      expectedNetProfit: expectedNet,
      realNetProfit: allTime.netProfit,
      cashEstimate: cash,
      /* money still available for stock = invested - paid to suppliers - small expenses */
      fundsLeft: r2(invested - purchaseTotals.paid - expenseTotal)
    }
  };
}

/* ---------------------------------------------------------
   Purchases  (= a Batch Plan line + its receipt in Purchases)
--------------------------------------------------------- */
function cleanDay(value, label) {
  const day = clip(value, 10) || todayStr();
  if (!parseDay(day)) fail((label || "Date") + " must look like 2026-12-31.");
  return day;
}

const BATCH_STATUS_FOR = { planned: "Planning", ordered: "Ordered", received: "Received", cancelled: "Closed" };

function ensureBatch(batchId, supplier, day, status) {
  const existing = T.batches.findBy("batch", batchId);
  if (existing) {
    const patch = {};
    if (supplier && !str(existing.supplier)) patch.supplier = supplier;
    if (day && !str(existing.orderDate)) patch.orderDate = day;
    if (status === "received" && canonKey(existing.status) !== "received" && canonKey(existing.status) !== "closed") {
      /* Batches.Status stays yours; only fill an empty one */
    }
    if (!str(existing.status)) patch.status = BATCH_STATUS_FOR[status] || "Planning";
    if (!str(existing.method)) patch.method = "Full model";
    if (Object.keys(patch).length) T.batches.update(existing._row, patch);
    return existing;
  }
  T.batches.append({
    batch: batchId, description: batchId === "Unbatched" ? "Purchases without a batch" : "Added from admin",
    supplier: supplier || "", orderDate: day || "", status: BATCH_STATUS_FOR[status] || "Planning", method: "Full model"
  });
  return T.batches.findBy("batch", batchId);
}

/* a product that is not in the shop yet becomes an inactive, hidden "Idea" row */
function ensureProductForPurchase(p, byId) {
  const id = clip(p.productId, 60);
  if (id && byId[id]) return byId[id];
  const name = clip(p.product, 140);
  if (!name) fail("Choose or type a product.");
  const dup = Object.keys(byId).map(function (k) { return byId[k]; }).filter(function (x) { return canonKey(x.name) === canonKey(name); })[0];
  if (dup) return dup;
  const newId = "ps-" + uid("").slice(0, 7);
  const record = buildProductRecord({
    name: name, price: num(p.sellPrice, 0), stock: 0, status: "inactive", images: [], weightG: num(p.weightG, 0),
    supplierPrice: num(p.unitCost, 0), costPrice: 0
  }, null);
  record.id = newId;
  record.status = "Idea";
  record.visibility = "hidden";
  record.createdAt = nowStr();
  record.updatedAt = nowStr();
  T.products.append(record);
  bumpVersion("catalog");
  logActivity("product.create", newId, name + " (from purchase)");
  const row = T.products.findBy("id", newId);
  byId[newId] = row;
  return row;
}

function purchaseSave(body) {
  requirePerm("finance.edit");
  if (!financeReady()) fail("The Business Manager tabs are not in this spreadsheet yet.", "missing_tab");
  const p = body.purchase || {};
  const qty = Math.floor(num(p.qty, 0));
  if (qty < 1 || qty > 100000) fail("Quantity must be 1 or more.");
  if (!clip(p.product, 120) && !str(p.productId)) fail("Choose or type a product.");
  const status = PURCHASE_STATUSES.indexOf(str(p.status)) === -1 ? "planned" : str(p.status);
  const num0 = function (v, label) { return moneyIn(v, label); };
  const input = {
    day: cleanDay(p.date), batch: clip(p.batch, 40) || "Unbatched", supplier: clip(p.supplier, 80),
    sellPrice: num0(p.sellPrice, "Sell price"), unitCost: num0(p.unitCost, "Unit cost"),
    weightG: num0(p.weightG, "Weight"), ratePerKg: num0(p.ratePerKg, "Shipping rate"),
    unitActual: num0(p.unitActual, "Actual unit cost"), shippingActual: num0(p.shippingActual, "Actual shipping"),
    discountActual: num0(p.discountActual, "Discount"), paid: num0(p.paid, "Paid"), notes: clip(p.notes, 400)
  };
  return withLock(function () {
    const byId = productMapById();
    const product = ensureProductForPurchase(p, byId);
    const label = productLabel(product);
    ensureBatch(input.batch, input.supplier, input.day, status);

    let plan = str(p.id) ? findRowById(T.batchPlan, p.id, "pl") : null;
    if (str(p.id) && !plan && !/^pr\d+$/.test(str(p.id))) fail("This purchase no longer exists.", "not_found");
    const planId = plan ? rowId(plan, "pl") : uid("pl");
    const planRecord = {
      batch: input.batch, product: label, qty: qty,
      unitPrice: input.unitCost > 0 ? input.unitCost : "", sellPrice: input.sellPrice > 0 ? input.sellPrice : "",
      weightG: input.weightG > 0 ? input.weightG : "", ratePerKg: input.ratePerKg > 0 ? input.ratePerKg : "",
      lineStatus: status, notes: input.notes, recId: planId
    };
    if (plan) T.batchPlan.update(plan._row, planRecord); else T.batchPlan.append(planRecord);

    /* receipt */
    const hasActual = input.unitActual > 0 || input.shippingActual > 0 || input.discountActual > 0 || input.paid > 0;
    const mine = T.purchases.readAll(true).filter(function (r) {
      return str(r.planRef) === planId || (/^pr\d+$/.test(str(p.id)) && ("pr" + r._row) === str(p.id));
    });
    if (hasActual || status === "received") {
      const old = mine[0];
      const cn = old ? num(old.cnCourier, 0) : 0;
      const bd = old ? num(old.bdCourier, 0) : 0;
      const receipt = {
        batch: input.batch, date: input.day, product: label,
        qtyReceived: status === "received" ? qty : 0,
        productCost: r2(input.unitActual * qty),
        cnCourier: cn || "", bdCourier: bd || "",
        intlShipping: Math.max(0, r2(input.shippingActual - cn - bd)) || "",
        discount: input.discountActual || "", paid: input.paid || "", planRef: planId
      };
      if (old) {
        T.purchases.update(old._row, receipt);
        mine.slice(1).forEach(function (extra) { T.purchases.remove(extra._row); });
      } else {
        T.purchases.append(Object.assign({ orderCode: "", notes: "" }, receipt));
      }
    } else {
      mine.forEach(function (r) { T.purchases.remove(r._row); });
    }
    recomputeProductCosts();
    bizReconcileStock("purchase");
    logActivity(plan ? "purchase.update" : "purchase.create", product.name, input.batch + " x" + qty);
    return { success: true, id: planId };
  });
}

function purchaseDelete(body) {
  requirePerm("finance.edit");
  if (!financeReady()) fail("The Business Manager tabs are not in this spreadsheet yet.", "missing_tab");
  return withLock(function () {
    const id = str(body.id);
    let name = "";
    let batch = "";
    const plan = findRowById(T.batchPlan, id, "pl");
    if (plan) {
      const planId = rowId(plan, "pl");
      name = str(plan.product);
      batch = str(plan.batch);
      T.purchases.readAll(true).filter(function (r) { return str(r.planRef) === planId; }).forEach(function (r) { T.purchases.remove(r._row); });
      T.batchPlan.remove(plan._row);
    } else if (/^pr\d+$/.test(id)) {
      const row = T.purchases.readAll(true).filter(function (r) { return ("pr" + r._row) === id; })[0];
      if (!row) fail("Purchase not found.", "not_found");
      name = str(row.product); batch = str(row.batch);
      T.purchases.remove(row._row);
    } else {
      fail("Purchase not found.", "not_found");
    }
    recomputeProductCosts();
    bizReconcileStock("purchase");
    logActivity("purchase.delete", name, batch);
    return { success: true };
  });
}

/* "Goods arrived": the plan line becomes received, a receipt row is written
   (from the estimate when you have no real numbers yet) and the stock goes up */
function purchaseReceive(body) {
  requirePerm("finance.edit");
  if (!financeReady()) fail("The Business Manager tabs are not in this spreadsheet yet.", "missing_tab");
  return withLock(function () {
    const bundle = financeBundle();
    const view = purchaseViews(bundle).filter(function (v) { return v.id === str(body.id); })[0];
    if (!view) fail("Purchase not found.", "not_found");
    const plan = findRowById(T.batchPlan, body.id, "pl");
    if (!plan) fail("Only planned purchases can be marked received here.", "bad_request");
    const planId = rowId(plan, "pl");
    const byId = bundle.products;
    const product = byId[view.productId];
    const est = planEstimate(plan, product, bundle.batches[plan.batch] || null, bundle.biz);
    const old = T.purchases.readAll(true).filter(function (r) { return str(r.planRef) === planId; })[0];
    const label = product ? productLabel(product) : str(plan.product);
    if (old) {
      T.purchases.update(old._row, { qtyReceived: view.qty, planRef: planId });
    } else {
      T.purchases.append({
        batch: str(plan.batch), date: todayStr(), orderCode: "", product: label, qtyReceived: view.qty,
        productCost: r2(est.item), cnCourier: r2(est.cn) || "", intlShipping: r2(est.intl) || "", bdCourier: r2(est.bd) || "",
        discount: r2(est.discount) || "", paid: "", notes: "from estimate - update with the real receipt", planRef: planId
      });
    }
    T.batchPlan.update(plan._row, { lineStatus: "received", recId: planId });
    recomputeProductCosts();
    bizReconcileStock("purchase");
    const costRow = product ? T.products.findBy("id", product.id) : null;
    logActivity("purchase.receive", view.product, "x" + view.qty);
    return { success: true, applied: !!costRow, costPerPiece: costRow ? num(costRow.costPrice, 0) : 0 };
  });
}

/* ---------------------------------------------------------
   Expenses and partner investment
--------------------------------------------------------- */
function expenseSave(body) {
  requirePerm("finance.edit");
  if (!T.expenses.exists()) fail("The Expenses tab is not in this spreadsheet yet.", "missing_tab");
  const e = body.expense || {};
  const amount = moneyIn(e.amount, "Amount");
  if (amount <= 0) fail("Enter the amount.");
  const record = {
    date: cleanDay(e.date),
    category: clip(e.category, 60) || "Other",
    description: clip(e.description, 120),
    amount: amount,
    notes: clip(e.notes, 300)
  };
  if (str(e.batch)) record.batch = clip(e.batch, 40);
  if (str(e.paidFrom)) record.paidFrom = clip(e.paidFrom, 30);
  if (!record.description) fail("Write what it was for.");
  return withLock(function () {
    const existing = str(e.id) ? findRowById(T.expenses, e.id, "ex") : null;
    if (str(e.id) && !existing) fail("This expense no longer exists.", "not_found");
    if (existing) {
      record.recId = rowId(existing, "ex");
      T.expenses.update(existing._row, record);
    } else {
      record.recId = uid("ex");
      T.expenses.append(record);
    }
    logActivity(existing ? "expense.update" : "expense.create", record.description, String(amount));
    return { success: true };
  });
}

function expenseDelete(body) {
  requirePerm("finance.edit");
  if (!T.expenses.exists()) fail("The Expenses tab is not in this spreadsheet yet.", "missing_tab");
  return withLock(function () {
    const row = findRowById(T.expenses, body.id, "ex");
    if (!row) fail("Expense not found.", "not_found");
    T.expenses.remove(row._row);
    logActivity("expense.delete", row.description, "");
    return { success: true };
  });
}

function investmentSave(body) {
  requirePerm("finance.edit");
  if (!T.investments.exists()) fail("The Investments tab is not in this spreadsheet yet.", "missing_tab");
  const i = body.investment || {};
  const amount = moneyIn(i.amount, "Amount");
  if (amount <= 0) fail("Enter the amount.");
  const partner = clip(i.partner, 40);
  if (!partner) fail("Write the partner's name.");
  const record = {
    date: cleanDay(i.date),
    partner: partner,
    kind: str(i.kind) === "withdrawal" ? "Withdrawal" : "Investment",
    amount: amount,
    notes: clip(i.notes, 300)
  };
  return withLock(function () {
    const existing = str(i.id) ? findRowById(T.investments, i.id, "in") : null;
    if (str(i.id) && !existing) fail("This entry no longer exists.", "not_found");
    if (existing) {
      record.recId = rowId(existing, "in");
      T.investments.update(existing._row, record);
    } else {
      record.recId = uid("in");
      T.investments.append(record);
    }
    logActivity(existing ? "investment.update" : "investment.create", partner, record.kind + " " + amount);
    return { success: true };
  });
}

function investmentDelete(body) {
  requirePerm("finance.edit");
  if (!T.investments.exists()) fail("The Investments tab is not in this spreadsheet yet.", "missing_tab");
  return withLock(function () {
    const row = findRowById(T.investments, body.id, "in");
    if (!row) fail("Entry not found.", "not_found");
    T.investments.remove(row._row);
    logActivity("investment.delete", row.partner, "");
    return { success: true };
  });
}

/* ---------------------------------------------------------
   Price calculator: cost + shipping in, selling prices out
--------------------------------------------------------- */
function priceCalc(body) {
  requirePerm("finance.view");
  const qty = Math.max(1, Math.floor(num(body.qty, 1)));
  const unit = moneyIn(body.unitCost, "Unit cost");
  const weight = moneyIn(body.weightG, "Weight");
  const rate = moneyIn(body.ratePerKg, "Shipping rate");
  const shipping = (weight / 1000) * rate;
  const perPiece = unit + shipping;
  const margin = Math.min(95, Math.max(0, num(body.targetMargin, CONFIG.TARGET_MARGIN_DEFAULT)));
  const sell = num(body.sellPrice, 0);
  const out = {
    success: true,
    shippingPerPiece: r2(shipping),
    costPerPiece: r2(perPiece),
    totalCost: r2(perPiece * qty),
    targetPrice: priceForMargin(perPiece, margin)
  };
  if (sell > 0) {
    out.profitPerPiece = r2(sell - perPiece);
    out.margin = r2(((sell - perPiece) / sell) * 100);
    out.roi = perPiece > 0 ? r2(((sell - perPiece) / perPiece) * 100) : 0;
    out.totalProfit = r2((sell - perPiece) * qty);
  }
  return out;
}
/* =========================================================
   BUSINESS SYNC  -  keeps the store and the business tabs
   of the spreadsheet saying the same thing.

   1. Store orders  -> Sales Log   (one row per product in an order)
   2. Purchases + manual Sales Log rows -> product stock
   3. Real purchase costs -> product "Cost Price"
   4. Typing in the sheet -> storefront / admin show it at once
      (an installable edit trigger clears the caches)

   Rows made from store orders have Source = "Website order" or
   "Form order". The store owns those rows; you own the
   "Delivery Cost You Paid" and "Notes" cells on them.
========================================================= */

const BIZ_SYNC_SOURCES = ["Website order", "Form order"];
const SALES_STATUS_FOR = {
  New: "Pending", Confirmed: "Pending", Processing: "Pending", Shipped: "Pending",
  Delivered: "Delivered", Cancelled: "Cancelled", Returned: "Returned"
};
const SALES_PAY_FOR = { "cash on delivery": "Cash on Delivery", bkash: "bKash", pickup: "Cash in hand", nagad: "Nagad" };

function logError(tag, error) {
  try { console.error(tag + ": " + (error && error.stack ? error.stack : String(error))); } catch (e) { /* ignore */ }
}

function markBizDirty() {
  try { setProp("PS_BIZ_DIRTY", String(new Date().getTime())); } catch (error) { /* best effort */ }
}

function bizIsDirty() {
  return Number(getProp("PS_BIZ_DIRTY", "0")) > Number(getProp("PS_BIZ_SYNCED", "0"));
}

function bizReady() {
  return T.salesLog.exists();
}

/* ---------------------------------------------------------
   1. Store orders -> Sales Log
--------------------------------------------------------- */
function desiredSalesRows(byId) {
  const orders = T.orders.readAll(true);
  const out = [];
  orders.forEach(function (row) {
    if (!str(row.orderId)) return;
    if (boolOf(row.trashed, false)) return;
    const status = SALES_STATUS_FOR[row.status || CONFIG.DEFAULT_STATUS] || "Pending";
    const source = str(row.source) === "form" ? "Form order" : "Website order";
    const pay = SALES_PAY_FOR[canonKey(row.payment)] || str(row.payment);
    let items = orderItems(row);
    const day = dayOf(row.timestamp) || todayStr();
    if (!items.length) {
      /* a Google Form answer with no item detail: one row for the whole order */
      const qty = Math.max(1, num(row.quantity, 1));
      const total = num(row.total, 0);
      out.push({
        syncKey: row.orderId + "#0", date: day, orderId: row.orderId, channel: "Website", customer: str(row.name),
        product: str(row.products) || "(order)", qty: qty, unitPrice: qty > 0 ? r2(total / qty) : 0,
        discount: 0, delivCharged: 0, payMethod: pay, status: status, source: source
      });
      return;
    }
    items.forEach(function (item, index) {
      const p = byId[item.id];
      out.push({
        syncKey: row.orderId + "#" + index, date: day, orderId: row.orderId, channel: "Website", customer: str(row.name),
        product: p ? productLabel(p) : (str(item.name) + " | " + str(item.id)),
        qty: item.qty, unitPrice: item.price,
        discount: index === 0 ? num(row.discount, 0) : 0,
        delivCharged: index === 0 ? num(row.deliveryCharge, 0) : 0,
        payMethod: pay, status: status, source: source
      });
    });
  });
  return out;
}

const SALES_OWNED = ["date", "orderId", "channel", "customer", "product", "qty", "unitPrice", "discount", "delivCharged", "payMethod", "status", "source"];

function sameCell(key, a, b) {
  if (key === "qty" || key === "unitPrice" || key === "discount" || key === "delivCharged") return Math.abs(num(a, 0) - num(b, 0)) < 0.005;
  return str(a) === str(b);
}

function syncSalesLogFromOrders() {
  if (!bizReady()) return { skipped: true };
  const byId = productMapById();
  const desired = desiredSalesRows(byId);
  const existing = T.salesLog.readAll(true).filter(function (r) { return BIZ_SYNC_SOURCES.indexOf(str(r.source)) !== -1; });
  const have = {};
  existing.forEach(function (r) { if (str(r.syncKey)) have[str(r.syncKey)] = r; });

  let added = 0;
  let updated = 0;
  let removed = 0;
  const toAdd = [];
  const wanted = {};
  desired.forEach(function (d) {
    wanted[d.syncKey] = true;
    const cur = have[d.syncKey];
    if (!cur) { toAdd.push(d); return; }
    const patch = {};
    SALES_OWNED.forEach(function (k) {
      if (!sameCell(k, cur[k], d[k])) patch[k] = d[k];
    });
    if (Object.keys(patch).length) { T.salesLog.update(cur._row, patch); updated++; }
  });
  existing.forEach(function (r) {
    if (!wanted[str(r.syncKey)]) { T.salesLog.remove(r._row); removed++; }
  });
  if (toAdd.length) { T.salesLog.appendMany(toAdd); added = toAdd.length; }
  return { added: added, updated: updated, removed: removed };
}

/* ---------------------------------------------------------
   2. Ledger -> stock
   stock(product) is the number the shop sells from. The sheet's
   ledger (pieces received in Purchases, minus pieces that left
   through hand-typed Sales Log rows) moves it, once, by the
   difference since the last time we looked.
--------------------------------------------------------- */
function ledgerTotals(biz, byId) {
  const ledger = {};
  const add = function (pid, n) {
    if (!pid) return;
    ledger[pid] = (ledger[pid] || 0) + n;
  };
  T.purchases.readAll(true).forEach(function (r) {
    add(idFromLabel(r.product, byId), num(r.qtyReceived, 0));
  });
  T.salesLog.readAll(true).forEach(function (r) {
    if (BIZ_SYNC_SOURCES.indexOf(str(r.source)) !== -1) return; /* the order flow already moved the stock */
    const rule = biz.rules[str(r.status) || "Delivered"];
    if (!rule) return;
    add(idFromLabel(r.product, byId), -num(r.qty, 0) * rule.stock);
  });
  return ledger;
}

function bizReconcileStock(reason) {
  if (!T.purchases.exists() || !T.salesLog.exists()) return { skipped: true };
  const biz = bizSettings(true);
  const byId = productMapById();
  const ledger = ledgerTotals(biz, byId);
  const rows = T.syncState.readAll(true);
  const state = {};
  rows.forEach(function (r) { state[r.key] = r; });

  /* first look: remember the ledger as it is, change no stock */
  if (!state.__init) {
    const batch = [{ key: "__init", value: 1 }];
    Object.keys(ledger).forEach(function (pid) { batch.push({ key: pid, value: ledger[pid] }); });
    T.syncState.appendMany(batch);
    hideSyncSheet();
    return { baseline: true };
  }

  let applied = 0;
  const writes = [];
  const adds = [];
  const pids = {};
  Object.keys(ledger).forEach(function (k) { pids[k] = true; });
  Object.keys(state).forEach(function (k) { if (k !== "__init") pids[k] = true; });
  Object.keys(pids).forEach(function (pid) {
    const now = ledger[pid] || 0;
    const was = state[pid] ? num(state[pid].value, 0) : 0;
    if (now === was) return;
    const product = byId[pid];
    if (product) {
      let delta = now - was;
      const p = productFromRow(product);
      if (!p.variants.length) {
        if (p.stock + delta < 0) delta = -p.stock; /* never below zero */
        if (delta !== 0) {
          changeStock(pid, "", delta, "Sheet: " + (reason || "purchases / sales log"), "");
          applied++;
        }
      }
    }
    if (state[pid]) writes.push({ row: state[pid]._row, value: now });
    else adds.push({ key: pid, value: now });
  });
  writes.forEach(function (w) { T.syncState.update(w.row, { value: w.value }); });
  if (adds.length) T.syncState.appendMany(adds);
  if (applied) bumpVersion("catalog");
  return { applied: applied };
}

function hideSyncSheet() {
  try {
    const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("Sync State");
    if (sheet && sheet.hideSheet) sheet.hideSheet();
  } catch (error) { /* cosmetic */ }
}

/* ---------------------------------------------------------
   everything, in the right order
--------------------------------------------------------- */
function bizSyncAll(reason) {
  if (!bizReady()) return { skipped: true };
  const stamp = String(new Date().getTime());
  return withLock(function () {
    const out = {};
    try { assignMissingOrderIds(); } catch (error) { logError("assignMissingOrderIds", error); }
    _bizCache = null;
    out.sales = syncSalesLogFromOrders();
    try { out.costs = recomputeProductCosts(); } catch (error) { logError("recomputeProductCosts", error); }
    try { out.stock = bizReconcileStock(reason || "sync"); } catch (error) { logError("bizReconcileStock", error); }
    setProp("PS_BIZ_SYNCED", stamp);
    setProp("PS_BIZ_LAST", nowStr());
    return out;
  });
}

function bizSyncIfDirty() {
  if (!bizReady() || !bizIsDirty()) return null;
  return bizSyncAll("dirty");
}

/* admin button / API: "sync now" */
function businessSync() {
  requirePerm("finance.edit");
  if (!bizReady()) fail("The Business Manager tabs are not in this spreadsheet yet.", "missing_tab");
  const out = bizSyncAll("manual");
  bumpVersion("catalog");
  return { success: true, result: out, last: getProp("PS_BIZ_LAST", "") };
}

function businessStatus() {
  requirePerm("finance.view");
  const status = triggerStatus();
  return {
    success: true,
    tabs: {
      salesLog: T.salesLog.exists(), batches: T.batches.exists(), batchPlan: T.batchPlan.exists(),
      purchases: T.purchases.exists(), expenses: T.expenses.exists(), investments: T.investments.exists()
    },
    triggers: status,
    lastSync: getProp("PS_BIZ_LAST", ""),
    dirty: bizIsDirty()
  };
}

/* ---------------------------------------------------------
   Triggers
--------------------------------------------------------- */
const EDIT_BUMPS = {
  "Products": ["catalog"], "Categories": ["catalog"], "Store Settings": ["settings"],
  "Site Content": ["content"], "Banners": ["banners"], "Reviews": ["reviews"],
  "Admin Users": ["admins"], "Coupons": []
};
const BIZ_TABS = ["Sales Log", "Purchases", "Batch Plan", "Batches", "Settings", "Expenses", "Investments", "Products"];

/* installable "on edit" trigger: whatever you type in the sheet shows up in the shop */
function onSheetEditTrigger(e) {
  resetRequestState();
  try {
    const sheet = e && e.range ? e.range.getSheet() : null;
    if (!sheet) return;
    const name = sheet.getName();
    let bumps = EDIT_BUMPS[name];
    const isOrders = /^form responses/i.test(name) || name === "Orders";
    if (isOrders) bumps = ["catalog"];
    if (bumps && bumps.length) bumpVersion.apply(null, bumps);
    if (name === "Products" || name === "Settings") bumpVersion("catalog");
    if (isOrders || BIZ_TABS.indexOf(name) !== -1) {
      markBizDirty();
      if (bizReady()) bizSyncAll("edit");
    }
  } catch (error) {
    logError("onSheetEdit", error);
  }
}

/* every few minutes: Form orders, pasted rows, and anything an edit trigger missed */
function bizTick() {
  resetRequestState();
  try {
    if (!bizReady()) return;
    const orders = T.orders.open();
    const rowsNow = String(orders.getLastRow());
    if (bizIsDirty() || rowsNow !== getProp("PS_BIZ_ORDERROWS", "")) {
      markBizDirty();
      bizSyncAll("tick");
      setProp("PS_BIZ_ORDERROWS", rowsNow);
      bumpVersion("catalog");
    }
  } catch (error) {
    logError("bizTick", error);
  }
}

function installBusinessTriggers() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const names = ["onSheetEditTrigger", "bizTick"];
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (names.indexOf(t.getHandlerFunction()) !== -1) ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger("onSheetEditTrigger").forSpreadsheet(ss).onEdit().create();
  ScriptApp.newTrigger("bizTick").timeBased().everyMinutes(5).create();
  return { success: true, triggers: triggerStatus() };
}

/* ---------------------------------------------------------
   One-time helper for moving to the new workbook:
   rename your OLD "Products" tab to "Products (old)" (before or after
   adding the new workbook tabs), then run  importLegacyProducts()
   from the Apps Script editor.
   Every product that exists in the old tab but not yet in the new
   Products tab is copied over - with pictures, variants and all.
   Products that are already in the new tab are never touched.
--------------------------------------------------------- */
function importLegacyProducts(oldTabName) {
  const name = oldTabName || "Products (old)";
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss.getSheetByName(name)) {
    return 'Tab "' + name + '" not found. Rename your old Products tab to exactly that, then run this again.';
  }
  if (!T.products.exists()) return "The new Products tab is missing.";
  const legacy = new Tbl(name, SCHEMAS.products, {});
  const have = {};
  T.products.readAll(true).forEach(function (r) { if (r.id) have[r.id] = true; });
  let added = 0, skipped = 0;
  legacy.readAll(true).forEach(function (row) {
    const id = str(row.id);
    if (!id || (!str(row.name))) return;
    if (have[id]) { skipped++; return; }
    const rec = {};
    SCHEMAS.products.forEach(function (def) {
      if (row[def.k] !== undefined && row[def.k] !== "") rec[def.k] = row[def.k];
    });
    if (!str(rec.status)) rec.status = "Active";
    if (!str(rec.visibility)) rec.visibility = "visible";
    T.products.append(rec);
    have[id] = true;
    added++;
  });
  bumpVersion("catalog");
  try { bizSyncAll("import"); } catch (error) { logError("importLegacyProducts", error); }
  return "Copied " + added + " product(s) from \"" + name + "\"; " + skipped + " already existed and were left alone.";
}
/* =========================================================
   ORDERS
   The FIRST sheet of the spreadsheet is the orders sheet
   (your Google Form responses).  New columns are added to
   the right automatically; nothing you already have moves.
========================================================= */

const LOCKED_STATUSES = ["Cancelled", "Returned"];
const EDITABLE_STATUSES = ["New", "Confirmed", "Processing"];

/* ---------------------------------------------------------
   ITEMS
--------------------------------------------------------- */
function parseCostData(text) {
  const s = str(text);
  if (!s) return [];
  return s.split("||").map(function (chunk) {
    const p = chunk.split("|").map(function (x) { return x.trim(); });
    if (p.length < 5) return null;
    return { id: p[0], variantId: "", name: p[1], variant: "", qty: num(p[2], 1), price: num(p[3], 0), cost: num(p[4], 0) };
  }).filter(Boolean);
}

function normalizeItems(list) {
  return listOf(list).map(function (i) {
    return {
      id: str(i.id),
      variantId: str(i.variantId),
      name: str(i.name),
      variant: str(i.variant),
      qty: Math.max(1, Math.floor(num(i.qty, 1))),
      price: num(i.price, 0),
      cost: num(i.cost, 0)
    };
  });
}

function orderItems(row) {
  const stored = normalizeItems(row.items);
  if (stored.length) return stored;
  return normalizeItems(parseCostData(row.costData));
}

function itemsText(items) {
  return items.map(function (i) {
    return i.name + (i.variant ? " (" + i.variant + ")" : "") + " × " + i.qty;
  }).join(", ");
}

function costDataText(items) {
  return items.map(function (i) {
    return [i.id, i.name + (i.variant ? " (" + i.variant + ")" : ""), i.qty, i.price, i.cost].join(" | ");
  }).join(" || ");
}

function itemsSubtotal(items) {
  return items.reduce(function (s, i) { return s + i.price * i.qty; }, 0);
}

function itemsQuantity(items) {
  return items.reduce(function (s, i) { return s + i.qty; }, 0);
}

/* ---------------------------------------------------------
   ORDER IDS
--------------------------------------------------------- */
function orderDayPrefix(day) {
  return "PS-" + str(day).replace(/-/g, "").slice(0, 8) + "-";
}

function nextOrderId(rows, day) {
  const prefix = orderDayPrefix(day || todayStr());
  let max = 0;
  rows.forEach(function (r) {
    if (r.orderId && r.orderId.indexOf(prefix) === 0) {
      const n = parseInt(r.orderId.slice(prefix.length), 10);
      if (n > max) max = n;
    }
  });
  return prefix + String(max + 1).padStart(3, "0");
}

/* give an ID + "New" status to rows that arrived straight from the Google Form */
function assignMissingOrderIds() {
  const rows = T.orders.readAll();
  const needs = rows.filter(function (r) { return !r.orderId || !r.status; });
  if (!needs.length) return [];
  return withLock(function () {
    const fresh = T.orders.readAll(true);
    const assigned = [];
    fresh.forEach(function (r) {
      if (r.orderId && r.status) return;
      const patch = {};
      if (!r.orderId) {
        patch.orderId = nextOrderId(fresh, dayOf(r.timestamp) || todayStr());
        r.orderId = patch.orderId;
      }
      if (!r.status) patch.status = CONFIG.DEFAULT_STATUS;
      if (!r.source) patch.source = "form";
      T.orders.update(r._row, patch);
      assigned.push(r.orderId);
    });
    return assigned;
  });
}

/* ---------------------------------------------------------
   TRACKING
--------------------------------------------------------- */
function trackToken(orderId, phone) {
  return sign("track:" + orderId + ":" + normalizePhone(phone)).slice(0, 12);
}

function trackUrl(order) {
  const base = str(getSettings().siteUrl);
  return base + "/track?o=" + encodeURIComponent(order.orderId) + "&t=" + trackToken(order.orderId, order.phone);
}

/* ---------------------------------------------------------
   VIEWS
--------------------------------------------------------- */
function orderView(row) {
  const items = orderItems(row);
  const subtotal = row.subtotal > 0 ? row.subtotal : (items.length ? itemsSubtotal(items) : row.total);
  return {
    orderId: row.orderId,
    timestamp: row.timestamp,
    name: row.name,
    phone: row.phone,
    email: row.email,
    address: row.address,
    area: row.area,
    products: row.products,
    quantity: row.quantity || itemsQuantity(items),
    total: row.total,
    payment: row.payment,
    delivery: row.delivery,
    note: row.note,
    status: row.status || CONFIG.DEFAULT_STATUS,
    subtotal: subtotal,
    discount: row.discount,
    coupon: row.coupon,
    deliveryCharge: row.deliveryCharge,
    zone: row.zone,
    whatsapp: row.whatsapp,
    customerId: row.customerId,
    items: items,
    paymentStatus: row.paymentStatus || "Unpaid",
    payRef: row.payRef,
    adminNote: row.adminNote,
    cancelReason: row.cancelReason,
    trashed: boolOf(row.trashed, false),
    source: row.source || "form",
    stockApplied: row.stockApplied,
    trackingCode: row.trackingCode,
    updatedAt: row.updatedAt,
    courier: row.courier || "",
    consignmentId: row.consignmentId || "",
    courierStatus: row.courierStatus || "",
    courierBookedAt: row.courierBookedAt || "",
    riskScore: row.riskScore === "" || row.riskScore === undefined ? null : row.riskScore,
    riskLevel: row.riskLevel || "",
    riskNotes: row.riskNotes || "",
    phone2: row.phone2 || "",
    district: row.district || "",
    courierPref: row.courierPref || "",
    courierNote: row.courierNote || "",
    codOverride: blankNum(row.codOverride),
    weightKg: blankNum(row.weightKg),
    courierFee: blankNum(row.courierFee),
    courierRaw: row.courierRaw || "",
    courierArea: row.courierArea && typeof row.courierArea === "object" ? row.courierArea : {},
    courierName: courierNameOf(row.courier),
    courierStatusText: courierStatusTextOf(row),
    courierPaidAt: row.courierPaidAt || "",
    courierPaidRef: row.courierPaidRef || "",
    notifiedKey: row.notifiedKey || "",
    needsNotify: needsNotifyOf(row),
    rowNumber: row._row
  };
}

function orderCostOf(view, finance) {
  if (!finance) return null;
  return view.items.reduce(function (s, i) { return s + i.cost * i.qty; }, 0);
}

/* what the printed invoice / packing slip needs (readable by anyone who can see orders) */
function printInfo() {
  const settings = getSettings();
  return {
    storeName: settings.storeName,
    phone: settings.phone,
    email: settings.email,
    address: settings.storeAddress,
    siteUrl: settings.siteUrl,
    footer: settings.invoiceFooter
  };
}

function ordersAdminList(body) {
  requirePerm("orders.view");
  assignMissingOrderIds();
  const finance = can("finance.view");
  const includeTrashed = !!(body && body.includeTrashed);
  const returnsByOrder = {};
  T.returns.readAll().forEach(function (r) {
    returnsByOrder[r.orderId] = (returnsByOrder[r.orderId] || 0) + 1;
  });
  const out = [];
  T.orders.readAll().forEach(function (row) {
    const view = orderView(row);
    if (view.trashed && !includeTrashed) return;
    if (!finance) {
      view.items = view.items.map(function (i) { return Object.assign({}, i, { cost: 0 }); });
    }
    view.returns = returnsByOrder[view.orderId] || 0;
    out.push(view);
  });
  out.reverse();
  return { success: true, orders: out, print: printInfo() };
}

function findOrderRow(orderId) {
  const id = str(orderId).toLowerCase();
  if (!id) return null;
  return T.orders.find(function (r) { return r.orderId.toLowerCase() === id; });
}

function orderDetail(body) {
  requirePerm("orders.view");
  const row = findOrderRow(body.orderId);
  if (!row) fail("Order not found.", "not_found");
  const view = orderView(row);
  if (!can("finance.view")) view.items = view.items.map(function (i) { return Object.assign({}, i, { cost: 0 }); });
  const history = T.orderHistory.filter(function (h) { return h.orderId === view.orderId; })
    .map(function (h) { return pickKeys(h, ["time", "actor", "action", "from", "to", "note"]); });
  const returns = T.returns.filter(function (r) { return r.orderId === view.orderId; }).map(returnView);
  const flag = view.phone ? T.customerFlags.findBy("phone", view.phone) : null;
  const others = view.phone
    ? T.orders.filter(function (r) { return r.phone === view.phone && r.orderId !== view.orderId && !boolOf(r.trashed, false); }).length
    : 0;
  return {
    success: true,
    order: view,
    history: history,
    returns: returns,
    customer: { blocked: !!(flag && flag.blocked), note: flag ? flag.note : "", otherOrders: others },
    risk: riskView(view),
    courierReady: crActive().length > 0,
    couriers: crActive().map(function (id) { return { id: id, name: courierNameOf(id) }; }),
    whatsapp: whatsappLinkFor(view),
    trackUrl: trackUrl(view),
    print: printInfo()
  };
}

function whatsappVars(view) {
  return {
    name: view.name.split(" ")[0] || view.name,
    orderId: view.orderId,
    status: view.status,
    total: fmtMoney(view.total),
    store: getSettings().storeName,
    trackUrl: trackUrl(view),
    tracking: view.trackingCode || "",
    courier: view.courierName || view.courier || ""
  };
}

function whatsappLinkFor(view, statusOverride) {
  const settings = getSettings();
  const templates = settings.waTemplates || {};
  const status = statusOverride || view.status;
  const template = templates[status] || SETTING_DEFS.waTemplates.def[status] || "";
  const text = fillTemplate(template, whatsappVars(view));
  const to = view.whatsapp || view.phone;
  return { to: to, text: text, url: buildWhatsAppUrl(to, text) };
}

/* ---------------------------------------------------------
   HISTORY
--------------------------------------------------------- */
function addHistory(orderId, action, from, to, note, customerVisible) {
  T.orderHistory.append({
    time: nowStr(), orderId: orderId, actor: actorName(), action: action,
    from: from || "", to: to || "", note: clip(note, 500), visible: customerVisible ? "yes" : ""
  });
  if (T.orderHistory.open().getLastRow() > 20000) T.orderHistory.trimTo(16000);
}

/* ---------------------------------------------------------
   DELIVERY ZONES
--------------------------------------------------------- */
function pickZone(settings, zoneId, area) {
  const zones = listOf(settings.deliveryZones);
  if (!zones.length) return null;
  if (zoneId) {
    const z = zones.filter(function (x) { return x.id === zoneId; })[0];
    if (z) return z;
  }
  const a = canonKey(area);
  if (a) {
    for (let i = 0; i < zones.length; i++) {
      const hit = zones[i].areas.some(function (kw) { return a.indexOf(canonKey(kw)) !== -1; });
      if (hit) return zones[i];
    }
  }
  return zones[0];
}

function deliveryFor(settings, subtotal, method, zoneId, area) {
  if (method === "Pickup") return { charge: 0, zone: null, free: false };
  const zone = pickZone(settings, zoneId, area);
  const base = zone ? zone.charge : num(settings.deliveryCharge, 0);
  const threshold = zone && zone.freeThreshold > 0 ? zone.freeThreshold : num(settings.freeDeliveryThreshold, 0);
  if (threshold > 0 && subtotal >= threshold) return { charge: 0, zone: zone, free: true };
  return { charge: base, zone: zone, free: false };
}

/* ---------------------------------------------------------
   CREATE ORDER  (web checkout  +  admin manual order)
--------------------------------------------------------- */
function cleanCustomerInput(c, admin) {
  const name = squash(clip(c && c.name, 80));
  if (name.length < 2) fail("Please enter your full name.");
  const phone = normalizePhone(c && c.phone);
  if (!isBdMobile(phone)) fail("Please enter a valid Bangladeshi mobile number (01XXXXXXXXX).");
  const email = str(c && c.email);
  if (email && !isEmail(email)) fail("That email address does not look right.");
  let whatsapp = normalizePhone(c && c.whatsapp);
  if (whatsapp && !isBdMobile(whatsapp)) fail("Please enter a valid WhatsApp number, or leave it empty.");
  let phone2 = normalizePhone(c && c.phone2);
  if (phone2 && !isBdMobile(phone2)) fail("Please enter a valid second phone number, or leave it empty.");
  if (phone2 === phone) phone2 = "";
  return {
    phone2: phone2,
    name: name,
    phone: phone,
    email: clip(email, 120),
    whatsapp: whatsapp,
    address: clip(c && c.address, 400),
    area: clip(c && c.area, 100)
  };
}

function resolveOrderItems(requested, admin) {
  const wanted = {};
  const order = [];
  listOf(requested).forEach(function (r) {
    const id = str(r && r.id);
    if (!id) return;
    const variantId = str(r.variantId);
    const key = id + "|" + variantId;
    const qty = Math.floor(num(r.qty, 0));
    if (qty < 1) return;
    if (!wanted[key]) {
      wanted[key] = { id: id, variantId: variantId, qty: 0, price: r.price };
      order.push(key);
    }
    wanted[key].qty += qty;
  });
  if (!order.length) fail("Your bag is empty.");
  if (order.length > CONFIG.MAX_ITEMS_PER_ORDER) fail("Too many different products in one order.");

  const catMap = categoryMap();
  const items = [];
  order.forEach(function (key) {
    const w = wanted[key];
    const row = findProductRow(w.id);
    if (!row) fail("One of the products is no longer available.", "stock");
    const p = productFromRow(row);
    if (!admin) {
      if (!productVisible(p, catMap) || p.status === "inactive") {
        fail("\"" + p.name + "\" is no longer available.", "stock");
      }
      if (w.qty > CONFIG.MAX_QTY_PER_LINE) fail("You can order at most " + CONFIG.MAX_QTY_PER_LINE + " of one product.");
    }
    let unit = p.price;
    let label = "";
    let available = p.stock;
    if (p.variants.length) {
      const v = p.variants.filter(function (x) { return x.id === w.variantId; })[0];
      if (!v) fail("Please choose an option for \"" + p.name + "\".", "stock");
      label = v.label;
      available = v.stock;
      if (v.price !== null) unit = v.price;
    } else if (w.variantId) {
      w.variantId = "";
    }
    if (admin && w.price !== undefined && w.price !== null && w.price !== "") unit = Math.max(0, taka(w.price));
    items.push({
      id: p.id, variantId: w.variantId, name: p.name, variant: label,
      qty: w.qty, price: unit, cost: p.costPrice, _available: available
    });
  });
  return items;
}

function createOrder(input, opts) {
  opts = opts || {};
  const admin = !!opts.admin;
  const settings = getSettings();
  const customer = cleanCustomerInput(input.customer, admin);

  /* delivery / payment */
  const deliveryMethod = input.delivery === "Pickup" ? "Pickup" : "Home Delivery";
  if (deliveryMethod === "Pickup" && !settings.pickupEnabled && !admin) fail("Pickup is not available right now.");
  if (deliveryMethod === "Home Delivery" && customer.address.length < 5) fail("Please enter your delivery address.");
  let payment = str(input.payment) || "Cash on Delivery";
  if (["Cash on Delivery", "Pickup", "bKash"].indexOf(payment) === -1) fail("Please choose a payment method.");
  if (!admin) {
    if (payment === "Cash on Delivery" && !settings.codEnabled) fail("Cash on Delivery is not available right now.");
    if (payment === "Pickup" && !settings.pickupEnabled) fail("Pickup is not available right now.");
    if (payment === "bKash" && !settings.bkashEnabled) fail("bKash payment is not available right now.");
  }
  let payRef = "";
  let paymentStatus = "Unpaid";
  if (payment === "bKash") {
    const trx = clip(input.payRef && input.payRef.trxId, 40);
    const sender = normalizePhone(input.payRef && input.payRef.sender);
    if (!admin && (trx.length < 6 || !/^[A-Za-z0-9]+$/.test(trx))) fail("Please enter the bKash transaction ID.");
    payRef = trx + (sender ? " (from " + sender + ")" : "");
    paymentStatus = "Pending verification";
  }
  if (admin && CONFIG.PAYMENT_STATUSES.indexOf(str(input.paymentStatus)) !== -1) paymentStatus = input.paymentStatus;

  const clientRef = clip(input.clientRef, 60);

  return withLock(function () {
    const rows = T.orders.readAll(true);

    if (clientRef) {
      const dup = rows.filter(function (r) { return r.idemKey === clientRef; })[0];
      if (dup) return { duplicate: true, order: orderView(dup) };
    }

    if (!admin) {
      const flag = T.customerFlags.findBy("phone", customer.phone);
      if (flag && flag.blocked) {
        fail("We are unable to take this order online. Please contact us on WhatsApp or phone.", "blocked");
      }
    }

    const items = resolveOrderItems(input.items, admin);
    if (!(admin && opts.skipStock)) {
      items.forEach(function (i) {
        if (i._available < i.qty) {
          fail(i._available > 0
            ? "Only " + i._available + " left of \"" + i.name + (i.variant ? " - " + i.variant : "") + "\"."
            : "\"" + i.name + (i.variant ? " - " + i.variant : "") + "\" is out of stock.", "stock");
        }
      });
    }
    items.forEach(function (i) { delete i._available; });

    const subtotal = itemsSubtotal(items);

    /* coupon */
    let discount = 0;
    let freeShip = false;
    let couponCode = "";
    if (str(input.coupon)) {
      const check = couponCheck(input.coupon, subtotal, customer.phone, rows);
      discount = check.discount;
      freeShip = check.freeShipping;
      couponCode = check.coupon.code;
    }
    if (admin && input.discount !== undefined && input.discount !== "") {
      discount = Math.min(subtotal, Math.max(0, taka(input.discount)));
    }
    const afterDiscount = Math.max(0, subtotal - discount);
    if (!admin && num(settings.minOrderAmount, 0) > 0 && afterDiscount < settings.minOrderAmount) {
      fail("The minimum order is " + fmtMoney(settings.minOrderAmount) + ".");
    }

    const delivery = deliveryFor(settings, subtotal, deliveryMethod, str(input.zoneId), customer.area);
    let deliveryCharge = freeShip ? 0 : delivery.charge;
    if (admin && input.deliveryCharge !== undefined && input.deliveryCharge !== "") {
      deliveryCharge = Math.max(0, taka(input.deliveryCharge));
    }
    const total = afterDiscount + deliveryCharge;

    const orderId = nextOrderId(rows, todayStr());
    const applyStock = !(admin && opts.skipStock);
    const lowAlerts = [];
    if (applyStock) {
      items.forEach(function (i) {
        const res = changeStock(i.id, i.variantId, -i.qty, "Order " + orderId, orderId);
        if (res.crossedLow) lowAlerts.push({ name: i.name + (i.variant ? " - " + i.variant : ""), stock: res.after });
      });
      bumpVersion("catalog");
    }
    if (couponCode) couponAdjustUsed(couponCode, 1);

    const status = admin && CONFIG.ALLOWED_STATUSES.indexOf(str(input.status)) !== -1 ? input.status : CONFIG.DEFAULT_STATUS;
    const record = {
      orderId: orderId,
      timestamp: new Date(),
      name: customer.name,
      phone: customer.phone,
      email: customer.email,
      address: deliveryMethod === "Pickup" && !customer.address ? "Pickup" : customer.address,
      area: customer.area,
      phone2: customer.phone2,
      district: clip(input.district, 40) || detectDistrict(customer.address, customer.area),
      courierPref: admin && COURIER_IDS.indexOf(str(input.courierPref)) !== -1 ? str(input.courierPref) : "",
      courierNote: admin ? clip(input.courierNote, 255) : "",
      codOverride: admin && input.codAmount !== undefined && input.codAmount !== "" && input.codAmount !== null ? Math.max(0, taka(input.codAmount)) : "",
      weightKg: admin && num(input.weightKg, 0) > 0 ? Math.min(30, num(input.weightKg, 0)) : "",
      products: itemsText(items),
      quantity: itemsQuantity(items),
      total: total,
      payment: payment,
      delivery: deliveryMethod,
      note: clip(input.note, 600),
      costData: costDataText(items),
      status: status,
      subtotal: subtotal,
      discount: discount,
      coupon: couponCode,
      deliveryCharge: deliveryCharge,
      zone: delivery.zone ? delivery.zone.name : "",
      whatsapp: customer.whatsapp,
      customerId: str(opts.customerId),
      items: items,
      paymentStatus: paymentStatus,
      payRef: payRef,
      source: admin ? (clip(input.source, 20) || "manual") : (/^landing:[a-z0-9-]{2,60}$/.test(str(input.source)) ? str(input.source) : "web"),
      stockApplied: applyStock ? "yes" : "",
      idemKey: clientRef,
      updatedAt: nowStr()
    };
    T.orders.append(record);
    /* the customer is kept in their own table - deleting this order later never removes them */
    try {
      customerUpsert({
        fromOrder: true, phone: customer.phone, email: customer.email, name: customer.name,
        address: customer.address, area: customer.area, time: nowStr(), source: admin ? "admin" : "web"
      });
    } catch (error) { console.error("customer upsert failed: " + error); }
    try { markCartRecovered(customer.phone, customer.email, orderId); } catch (error) { /* optional */ }
    addHistory(orderId, admin ? "Order created by staff" : "Order placed", "", status, "", true);
    if (admin) logActivity("order.create", orderId, fmtMoney(total));

    const view = orderView(Object.assign({ _row: 0 }, record, { timestamp: nowStr(), trashed: "" }));
    return { duplicate: false, order: view, lowAlerts: lowAlerts };
  });
}

function placeOrderPublic(body) {
  if (str(body.hp)) fail("Your order could not be placed. Please try again.");
  const settings = getSettings();
  if (settings.maintenanceMode) fail(settings.maintenanceMessage || "The store is updating. Please try later.", "maintenance");
  const account = body.customerToken ? authenticateCustomer(body.customerToken) : null;
  if (!settings.guestCheckout && !account) fail("Please log in to place an order.", "auth");

  const phone = normalizePhone(body.customer && body.customer.phone);
  /* a retried request (same clientRef) must always get its original answer */
  const clientRef = clip(body.clientRef, 60);
  const dup = clientRef ? T.orders.find(function (r) { return r.idemKey === clientRef; }) : null;
  if (dup) return placeOrderResponse(orderView(dup), true);

  rateCheck("order:" + phone, 5, "You have placed several orders just now. Please wait a few minutes.");
  rateCheck("order:all", 150, "We are receiving a lot of orders. Please try again in a minute.");

  const result = createOrder(body, { admin: false, customerId: account ? account.id : "" });
  const order = result.order;
  if (!result.duplicate) {
    try {
      if (courierCfg().fraudAtOrder && fraudCouriers().length) fraudLookup(phone, { budgetMs: 6000 });
      riskAssess(order.orderId);
    } catch (error) { console.error("risk check failed: " + error); }
    rateHit("order:" + phone, 600);
    rateHit("order:all", 600);
    afterOrderPlaced(order, result.lowAlerts);
  }
  return placeOrderResponse(order, result.duplicate);
}

function placeOrderResponse(order, duplicate) {
  return {
    success: true,
    duplicate: duplicate,
    orderId: order.orderId,
    token: trackToken(order.orderId, order.phone),
    total: order.total,
    subtotal: order.subtotal,
    discount: order.discount,
    deliveryCharge: order.deliveryCharge,
    payment: order.payment,
    paymentStatus: order.paymentStatus,
    items: order.items.map(function (i) { return { name: i.name, variant: i.variant, qty: i.qty, price: i.price }; })
  };
}

function orderCreateManual(body) {
  requirePerm("orders.edit");
  const result = createOrder(body, {
    admin: true,
    skipStock: boolOf(body.skipStock, false)
  });
  if (!result.duplicate) {
    try {
      if (courierCfg().fraudAtOrder && fraudCouriers().length) fraudLookup(normalizePhone(result.order.phone), { budgetMs: 8000 });
      riskAssess(result.order.orderId);
    } catch (error) { console.error("risk check failed: " + error); }
  }
  if (!result.duplicate && boolOf(body.notify, false)) {
    afterOrderPlaced(result.order, result.lowAlerts);
  } else if (!result.duplicate) {
    sendLowStockAlert(result.lowAlerts);
  }
  return { success: true, order: result.order };
}

/* ---------------------------------------------------------
   STATUS CHANGES
--------------------------------------------------------- */
function restockOrder(row, view, reason) {
  if (row.stockApplied !== "yes") return 0;
  let n = 0;
  view.items.forEach(function (i) {
    if (!i.id) return;
    try {
      changeStock(i.id, i.variantId, i.qty, reason, view.orderId);
      n++;
    } catch (error) {
      /* product deleted for good: nothing to restock */
    }
  });
  bumpVersion("catalog");
  return n;
}

function reapplyStock(view, reason) {
  view.items.forEach(function (i) {
    if (!i.id) return;
    changeStock(i.id, i.variantId, -i.qty, reason, view.orderId);
  });
  bumpVersion("catalog");
}

function orderUpdateStatus(body) {
  requirePerm("orders.edit");
  const status = str(body.status);
  if (CONFIG.ALLOWED_STATUSES.indexOf(status) === -1) fail("Unknown status.");
  const reason = clip(body.reason, 300);

  const outcome = withLock(function () {
    const row = findOrderRow(body.orderId);
    if (!row) fail("Order not found.", "not_found");
    if (boolOf(row.trashed, false)) fail("This order is in the trash. Restore it first.");
    const from = row.status || CONFIG.DEFAULT_STATUS;
    if (from === status) return { unchanged: true, row: row };

    const reopening = LOCKED_STATUSES.indexOf(from) !== -1;
    if (reopening) {
      if (_actor.role !== "owner") fail("A " + from.toLowerCase() + " order is locked. Only the owner can reopen it.", "locked");
      if (!reason) fail("Please give a reason for reopening this order.");
    }
    if (status === "Cancelled" && reason.length < 3) fail("Please write why this order is being cancelled.");
    if (status === "Returned" && ["Delivered", "Shipped"].indexOf(from) === -1) {
      fail("Only shipped or delivered orders can be marked as returned.");
    }

    const view = orderView(row);
    const patch = { status: status, updatedAt: nowStr() };

    if (status === "Cancelled") {
      patch.cancelReason = reason;
      if (restockOrder(row, view, "Order " + view.orderId + " cancelled")) patch.stockApplied = "restocked";
      if (row.coupon) couponAdjustUsed(row.coupon, -1);
    } else if (status === "Returned") {
      patch.cancelReason = reason;
      if (boolOf(body.restock, false) && restockOrder(row, view, "Order " + view.orderId + " returned")) patch.stockApplied = "restocked";
    } else if (reopening) {
      if (row.stockApplied === "restocked" && view.items.length) {
        reapplyStock(view, "Order " + view.orderId + " reopened");
        patch.stockApplied = "yes";
      }
      if (row.coupon && from === "Cancelled") couponAdjustUsed(row.coupon, 1);
      patch.cancelReason = "";
    }

    T.orders.update(row._row, patch);
    addHistory(view.orderId, "Status changed", from, status, reason, true);
    logActivity("order.status", view.orderId, from + " -> " + status);
    const fresh = Object.assign({}, row, patch);
    return { unchanged: false, row: fresh, from: from };
  });

  const view = orderView(outcome.row);
  if (outcome.unchanged) return { success: true, unchanged: true, order: view };

  let notified = { email: false, whatsapp: false };
  if (boolOf(body.notify, true)) {
    notified = notifyStatusChange(view, outcome.from);
  }
  let finalView = view;
  if (notified.email || notified.whatsapp) {
    const again = findOrderRow(view.orderId);
    if (again) { T.orders.update(again._row, { notifiedKey: notifyKeyOf(again) }); finalView = orderView(findOrderRow(view.orderId)); }
  }
  try { courierAfterStatus(finalView); } catch (error) { console.error(error); }
  return {
    success: true,
    order: finalView,
    notified: notified,
    whatsapp: whatsappLinkFor(finalView)
  };
}

/* ---------------------------------------------------------
   EDIT FIELDS / ITEMS
--------------------------------------------------------- */
function orderUpdateFields(body) {
  requirePerm("orders.edit");
  const patchIn = body.patch || {};
  return withLock(function () {
    const row = findOrderRow(body.orderId);
    if (!row) fail("Order not found.", "not_found");
    if (boolOf(row.trashed, false)) fail("This order is in the trash.");
    const view = orderView(row);
    const patch = { updatedAt: nowStr() };
    const changes = [];

    if (patchIn.name !== undefined) {
      const name = squash(clip(patchIn.name, 80));
      if (name.length < 2) fail("Name is too short.");
      patch.name = name; changes.push("name");
    }
    if (patchIn.phone !== undefined) {
      const phone = normalizePhone(patchIn.phone);
      if (!isBdMobile(phone)) fail("Phone number does not look right.");
      patch.phone = phone; changes.push("phone");
    }
    if (patchIn.whatsapp !== undefined) {
      const w = normalizePhone(patchIn.whatsapp);
      if (w && !isBdMobile(w)) fail("WhatsApp number does not look right.");
      patch.whatsapp = w; changes.push("whatsapp");
    }
    if (patchIn.email !== undefined) {
      const email = str(patchIn.email);
      if (email && !isEmail(email)) fail("Email does not look right.");
      patch.email = clip(email, 120); changes.push("email");
    }
    if (patchIn.address !== undefined) { patch.address = clip(patchIn.address, 400); changes.push("address"); }
    if (patchIn.area !== undefined) { patch.area = clip(patchIn.area, 100); changes.push("area"); }
    if (patchIn.note !== undefined) { patch.note = clip(patchIn.note, 600); changes.push("note"); }
    if (patchIn.phone2 !== undefined) {
      const p2 = normalizePhone(patchIn.phone2);
      if (p2 && !isBdMobile(p2)) fail("Second phone number does not look right.");
      patch.phone2 = p2; changes.push("second phone");
    }
    if (patchIn.district !== undefined) { patch.district = clip(patchIn.district, 40); changes.push("district"); }
    if (patchIn.courierPref !== undefined) {
      if (patchIn.courierPref && patchIn.courierPref !== "auto" && COURIER_IDS.indexOf(str(patchIn.courierPref)) === -1) fail("Unknown courier.");
      patch.courierPref = patchIn.courierPref === "auto" ? "" : str(patchIn.courierPref); changes.push("courier choice");
    }
    if (patchIn.courierNote !== undefined) { patch.courierNote = clip(patchIn.courierNote, 255); changes.push("courier instruction"); }
    if (patchIn.codOverride !== undefined) {
      patch.codOverride = patchIn.codOverride === "" || patchIn.codOverride === null ? "" : Math.max(0, taka(patchIn.codOverride)); changes.push("COD amount");
    }
    if (patchIn.weightKg !== undefined) {
      patch.weightKg = patchIn.weightKg === "" || patchIn.weightKg === null ? "" : Math.min(30, Math.max(0.1, num(patchIn.weightKg, 0.5))); changes.push("weight");
    }
    if (patchIn.courierArea !== undefined && typeof patchIn.courierArea === "object") { patch.courierArea = patchIn.courierArea; changes.push("courier area"); }
    if (patchIn.adminNote !== undefined) { patch.adminNote = clip(patchIn.adminNote, 1000); changes.push("admin note"); }
    if (patchIn.trackingCode !== undefined) { patch.trackingCode = clip(patchIn.trackingCode, 60); changes.push("tracking code"); }
    if (patchIn.paymentStatus !== undefined) {
      if (CONFIG.PAYMENT_STATUSES.indexOf(patchIn.paymentStatus) === -1) fail("Unknown payment status.");
      patch.paymentStatus = patchIn.paymentStatus; changes.push("payment status");
    }
    if (patchIn.payment !== undefined && ["Cash on Delivery", "Pickup", "bKash"].indexOf(patchIn.payment) !== -1) {
      patch.payment = patchIn.payment; changes.push("payment");
    }
    if (patchIn.delivery !== undefined && ["Home Delivery", "Pickup"].indexOf(patchIn.delivery) !== -1) {
      patch.delivery = patchIn.delivery; changes.push("delivery");
    }

    let items = view.items;
    let itemsChanged = false;
    if (Array.isArray(patchIn.items)) {
      if (EDITABLE_STATUSES.indexOf(view.status) === -1) fail("Items can only be edited while the order is New, Confirmed or Processing.");
      if (!view.items.length && row.stockApplied === "yes") fail("This order has no item details, so items cannot be edited.");
      const oldQty = {};
      view.items.forEach(function (i) { oldQty[i.id + "|" + i.variantId] = (oldQty[i.id + "|" + i.variantId] || 0) + i.qty; });

      const merged = patchIn.items.map(function (i) {
        const existing = view.items.filter(function (o) { return o.id === str(i.id) && o.variantId === str(i.variantId); })[0];
        return { id: i.id, variantId: i.variantId, qty: i.qty, price: i.price !== undefined && i.price !== "" ? i.price : (existing ? existing.price : undefined) };
      });
      const resolved = resolveOrderItems(merged, true);
      const newQty = {};
      resolved.forEach(function (i) { newQty[i.id + "|" + i.variantId] = i.qty; });

      if (row.stockApplied === "yes") {
        const keys = {};
        Object.keys(oldQty).forEach(function (k) { keys[k] = true; });
        Object.keys(newQty).forEach(function (k) { keys[k] = true; });
        /* first take stock for increases (can fail), then give back decreases */
        Object.keys(keys).forEach(function (k) {
          const diff = (newQty[k] || 0) - (oldQty[k] || 0);
          if (diff > 0) {
            const parts = k.split("|");
            changeStock(parts[0], parts[1], -diff, "Order " + view.orderId + " edited", view.orderId);
          }
        });
        Object.keys(keys).forEach(function (k) {
          const diff = (newQty[k] || 0) - (oldQty[k] || 0);
          if (diff < 0) {
            const parts = k.split("|");
            changeStock(parts[0], parts[1], -diff, "Order " + view.orderId + " edited", view.orderId);
          }
        });
        bumpVersion("catalog");
      }
      items = resolved.map(function (i) { delete i._available; return i; });
      itemsChanged = true;
      changes.push("items");
    }

    let discount = patchIn.discount !== undefined ? Math.max(0, taka(patchIn.discount)) : view.discount;
    let deliveryCharge = patchIn.deliveryCharge !== undefined ? Math.max(0, taka(patchIn.deliveryCharge)) : view.deliveryCharge;
    if (itemsChanged || patchIn.discount !== undefined || patchIn.deliveryCharge !== undefined) {
      const subtotal = itemsChanged ? itemsSubtotal(items) : view.subtotal;
      discount = Math.min(discount, subtotal);
      patch.subtotal = subtotal;
      patch.discount = discount;
      patch.deliveryCharge = deliveryCharge;
      patch.total = Math.max(0, subtotal - discount) + deliveryCharge;
      if (itemsChanged) {
        patch.items = items;
        patch.products = itemsText(items);
        patch.quantity = itemsQuantity(items);
        patch.costData = costDataText(items);
      }
      if (patchIn.discount !== undefined) changes.push("discount");
      if (patchIn.deliveryCharge !== undefined) changes.push("delivery charge");
    }

    if (!changes.length) return { success: true, unchanged: true, order: view };
    T.orders.update(row._row, patch);
    addHistory(view.orderId, "Edited", "", "", changes.join(", "), false);
    logActivity("order.edit", view.orderId, changes.join(", "));
    return { success: true, order: orderView(Object.assign({}, row, patch)) };
  });
}

/* ---------------------------------------------------------
   TRASH
--------------------------------------------------------- */
function orderTrash(body) {
  requirePerm("orders.trash");
  return withLock(function () {
    const row = findOrderRow(body.orderId);
    if (!row) fail("Order not found.", "not_found");
    if (row.stockApplied === "yes") {
      fail("Cancel this order first so its stock goes back, then move it to the trash.");
    }
    T.orders.update(row._row, { trashed: "yes", updatedAt: nowStr() });
    addHistory(row.orderId, "Moved to trash", "", "", "", false);
    logActivity("order.trash", row.orderId, "");
    return { success: true };
  });
}

function orderRestore(body) {
  requirePerm("orders.trash");
  return withLock(function () {
    const row = findOrderRow(body.orderId);
    if (!row) fail("Order not found.", "not_found");
    T.orders.update(row._row, { trashed: "", updatedAt: nowStr() });
    addHistory(row.orderId, "Restored from trash", "", "", "", false);
    logActivity("order.restore", row.orderId, "");
    return { success: true };
  });
}

function orderPurge(body) {
  requirePerm("orders.delete");
  return withLock(function () {
    const row = findOrderRow(body.orderId);
    if (!row) fail("Order not found.", "not_found");
    if (!boolOf(row.trashed, false)) fail("Only orders in the trash can be removed permanently.");
    T.orders.remove(row._row);
    logActivity("order.purge", row.orderId, "");
    return { success: true };
  });
}

/* ---------------------------------------------------------
   PUBLIC TRACKING  +  CUSTOMER VIEW
--------------------------------------------------------- */
function customerSafeOrder(view) {
  const history = T.orderHistory.filter(function (h) { return h.orderId === view.orderId && h.visible === "yes"; });
  const timeline = history.map(function (h) {
    return { time: h.time, status: h.to || h.action, note: h.action === "Status changed" && h.to === "Cancelled" ? "" : h.note };
  });
  if (!timeline.length) timeline.push({ time: view.timestamp, status: "New", note: "" });
  return {
    orderId: view.orderId,
    placedAt: view.timestamp,
    status: view.status,
    firstName: (view.name || "").split(" ")[0],
    items: view.items.map(function (i) { return { id: i.id, variantId: i.variantId, name: i.name, variant: i.variant, qty: i.qty, price: i.price }; }),
    products: view.items.length ? "" : view.products,
    subtotal: view.subtotal,
    discount: view.discount,
    deliveryCharge: view.deliveryCharge,
    total: view.total,
    payment: view.payment,
    paymentStatus: view.paymentStatus,
    delivery: view.delivery,
    area: view.area,
    coupon: view.coupon,
    trackingCode: view.trackingCode,
    courier: view.courier ? { name: view.courierName, status: view.courierStatus, text: view.courierStatusText } : null,
    cancelReason: view.status === "Cancelled" ? view.cancelReason : "",
    timeline: timeline,
    token: trackToken(view.orderId, view.phone)
  };
}

function trackOrderPublic(body) {
  const id = str(body.orderId).toUpperCase();
  if (!id) fail("Please enter your order number.");
  rateLimit("track:" + id, 12, 600, "Too many attempts. Please wait a few minutes.");
  rateLimit("track:all", 300, 600, "Too many attempts. Please wait a few minutes.");
  const row = findOrderRow(id);
  const phone = normalizePhone(body.phone);
  const tokenOk = body.token && row && constantTimeEquals(trackToken(row.orderId, row.phone), str(body.token));
  const phoneOk = row && phone && (phone === row.phone || (row.whatsapp && phone === row.whatsapp));
  if (!row || boolOf(row.trashed, false) || !(tokenOk || phoneOk)) {
    fail("We could not find an order with those details.", "not_found");
  }
  const safe = customerSafeOrder(orderView(row));
  try { const live = courierLive(row); if (live) safe.courier = { name: live.name, status: live.status, text: live.text }; } catch (error) { console.error(error); }
  return { success: true, order: safe };
}

/* ---------------------------------------------------------
   CUSTOMERS  (list / segments / broadcast live in 07b-customers.gs)
--------------------------------------------------------- */
function customerKeyOf(row) {
  return str(row.phone || row.email || row.name).toLowerCase();
}

function customerDetail(body) {
  requirePerm("customers.view");
  const phone = normalizePhone(body.phone);
  const key = str(body.id).toLowerCase();
  const orders = T.orders.filter(function (r) {
    return !boolOf(r.trashed, false) && ((phone && r.phone === phone) || (key && customerKeyOf(r) === key));
  }).map(orderView).reverse();
  const flag = phone ? T.customerFlags.findBy("phone", phone) : null;
  const account = phone ? T.accounts.findBy("phone", phone) : null;
  const record = key ? T.customers.findBy("key", key) : null;
  return {
    success: true,
    customer: record ? pickKeys(record, ["key", "created", "source", "lastOrderAt", "deleted"]) : null,
    orders: orders,
    flag: flag ? pickKeys(flag, ["blocked", "blockReason", "note", "tags", "hidden"]) : null,
    account: account ? { id: account.id, created: account.created, lastLogin: account.lastLogin, disabled: account.disabled } : null
  };
}

function customerFlagSave(body) {
  requirePerm("customers.edit");
  const phone = normalizePhone(body.phone);
  if (!phone) fail("Phone number is required.");
  return withLock(function () {
    const existing = T.customerFlags.findBy("phone", phone);
    const record = { phone: phone, updatedAt: nowStr() };
    if (body.name !== undefined) record.name = clip(body.name, 80);
    if (body.blocked !== undefined) record.blocked = boolOf(body.blocked, false);
    if (body.blockReason !== undefined) record.blockReason = clip(body.blockReason, 300);
    if (body.note !== undefined) record.note = clip(body.note, 1000);
    if (body.tags !== undefined) record.tags = clip(body.tags, 120);
    if (body.hidden !== undefined) record.hidden = boolOf(body.hidden, false);
    if (body.autoFlag !== undefined) record.autoFlag = clip(body.autoFlag, 80);
    if (existing) T.customerFlags.update(existing._row, record);
    else T.customerFlags.append(record);
    logActivity("customer.flag", phone, pickKeys(body, ["blocked", "hidden", "note"]));
    return { success: true };
  });
}
/* =========================================================
   CUSTOMERS  -  a real table, separate from orders
   Deleting an order never removes the customer. A customer
   goes away only when you press "Delete customer" (their
   orders stay in the Orders sheet).
========================================================= */

function ageMinutes(timeString) {
  try {
    const d = Utilities.parseDate(str(timeString), tz(), "yyyy-MM-dd HH:mm:ss");
    return Math.max(0, Math.floor((new Date().getTime() - d.getTime()) / 60000));
  } catch (error) {
    return 0;
  }
}

function ageDays(timeString) {
  const day = parseDay(dayOf(timeString));
  const today = parseDay(todayStr());
  if (!day || !today) return 0;
  return Math.max(0, Math.round((today.getTime() - day.getTime()) / 86400000));
}

/* add or refresh one customer (called whenever an order is placed) */
function customerUpsert(info) {
  const key = customerKeyOf(info);
  if (!key) return null;
  const when = str(info.time) || nowStr();
  const existing = T.customers.findBy("key", key);
  if (!existing) {
    T.customers.append({
      key: key, phone: normalizePhone(info.phone), name: clip(info.name, 80), email: clip(info.email, 120),
      address: clip(info.address, 400), area: clip(info.area, 100), source: str(info.source) || "web",
      created: when, lastOrderAt: info.fromOrder ? when : "", deleted: false, deletedAt: ""
    });
    return key;
  }
  const patch = {};
  if (info.name && (info.fromOrder || !existing.name)) patch.name = clip(info.name, 80);
  if (info.phone && !existing.phone) patch.phone = normalizePhone(info.phone);
  if (info.email && !existing.email) patch.email = clip(info.email, 120);
  if (info.address && (!existing.address || info.fromOrder)) patch.address = clip(info.address, 400);
  if (info.area && (!existing.area || info.fromOrder)) patch.area = clip(info.area, 100);
  if (info.fromOrder && str(when) > str(existing.lastOrderAt)) patch.lastOrderAt = when;
  /* a brand-new order always brings a deleted customer back */
  if (existing.deleted && (info.force || info.fromOrder)) {
    patch.deleted = false;
    patch.deletedAt = "";
  }
  if (Object.keys(patch).length) T.customers.update(existing._row, patch);
  return key;
}

/* make sure every person who ordered or registered is in the table
   (one-time backfill of old orders, and Google Form orders) */
function syncCustomers() {
  const have = {};
  T.customers.readAll(true).forEach(function (r) { have[r.key] = r; });
  const fresh = {};
  const revive = {};

  T.orders.readAll().forEach(function (o) {
    if (boolOf(o.trashed, false)) return;
    const key = customerKeyOf(o);
    if (!key) return;
    const row = have[key];
    const when = str(o.timestamp);
    if (row) {
      if (row.deleted && when > str(row.deletedAt)) revive[key] = row;
      return;
    }
    let entry = fresh[key];
    if (!entry) {
      entry = fresh[key] = {
        key: key, phone: o.phone, name: o.name, email: o.email, address: o.address, area: o.area,
        source: "orders", created: when, lastOrderAt: when, deleted: false, deletedAt: ""
      };
    }
    if (when >= str(entry.lastOrderAt)) {
      entry.lastOrderAt = when;
      if (o.name) entry.name = o.name;
    }
    if (when < str(entry.created)) entry.created = when;
    if (!entry.email && o.email) entry.email = o.email;
    if (!entry.address && o.address) entry.address = o.address;
    if (!entry.area && o.area) entry.area = o.area;
  });

  T.accounts.readAll().forEach(function (a) {
    const key = customerKeyOf(a);
    if (!key || have[key] || fresh[key]) return;
    fresh[key] = {
      key: key, phone: a.phone, name: a.name, email: a.email, address: "", area: "",
      source: "account", created: a.created || nowStr(), lastOrderAt: "", deleted: false, deletedAt: ""
    };
  });

  const list = Object.keys(fresh).map(function (k) { return fresh[k]; });
  if (list.length) T.customers.appendMany(list);
  Object.keys(revive).forEach(function (k) {
    T.customers.update(revive[k]._row, { deleted: false, deletedAt: "" });
  });
  return list.length;
}

function segmentsFor(c, settings) {
  const out = [];
  const vipSpent = num(settings.vipMinSpent, 10000);
  const vipOrders = num(settings.vipMinOrders, 5);
  const inactiveDays = Math.max(1, num(settings.inactiveDays, 60));
  const live = c.orders - c.cancelled;
  if (c.blocked) out.push("blocked");
  if (live <= 0) out.push("noOrders");
  if ((vipSpent > 0 && c.totalSpent >= vipSpent) || (vipOrders > 0 && live >= vipOrders)) out.push("vip");
  if (live >= 2) out.push("repeat");
  if (live === 1) out.push("firstTimer");
  if (live >= 1 && c.daysSince > inactiveDays) out.push("inactive");
  if (live >= 1 && c.daysSince <= 30) out.push("recent");
  return out;
}

/* the full customer list (used by the list screen and by broadcasts) */
function customersBuild() {
  syncCustomers();
  const settings = getSettings();
  const flags = {};
  T.customerFlags.readAll().forEach(function (f) { flags[f.phone] = f; });
  const accounts = {};
  T.accounts.readAll().forEach(function (a) { accounts[a.phone] = a; });

  const agg = {};
  T.orders.readAll().forEach(function (o) {
    if (boolOf(o.trashed, false)) return;
    const key = customerKeyOf(o);
    if (!key) return;
    const dead = CONFIG.DEAD_STATUSES.indexOf(o.status) !== -1;
    const a = agg[key] || (agg[key] = { orders: 0, cancelled: 0, totalSpent: 0, last: "", first: "", ids: [], name: "" });
    a.orders += 1;
    a.ids.push(o.orderId);
    if (dead) a.cancelled += 1;
    else a.totalSpent += o.total;
    if (str(o.timestamp) >= str(a.last)) { a.last = o.timestamp; if (o.name) a.name = o.name; }
    if (!a.first || str(o.timestamp) < str(a.first)) a.first = o.timestamp;
  });

  const list = [];
  T.customers.readAll().forEach(function (c) {
    if (c.deleted) return;
    const flag = c.phone ? flags[c.phone] : null;
    if (flag && flag.hidden) return;
    const a = agg[c.key] || { orders: 0, cancelled: 0, totalSpent: 0, last: "", first: "", ids: [], name: "" };
    const last = a.last || c.lastOrderAt || "";
    const customer = {
      id: c.key, name: a.name || c.name, phone: c.phone, email: c.email, address: c.address, area: c.area,
      orders: a.orders, cancelled: a.cancelled, totalSpent: a.totalSpent,
      lastOrder: last, firstOrder: a.first || c.created, orderIds: a.ids,
      blocked: !!(flag && flag.blocked), note: flag ? flag.note : "", tags: flag ? flag.tags : "",
      hasAccount: !!(c.phone && accounts[c.phone]), source: c.source, created: c.created,
      daysSince: last ? ageDays(last) : 9999
    };
    customer.segments = segmentsFor(customer, settings);
    list.push(customer);
  });
  return list;
}

function customersAdminList() {
  requirePerm("customers.view");
  assignMissingOrderIds();
  const list = customersBuild().sort(function (a, b) {
    return b.orders - a.orders || (str(b.lastOrder) > str(a.lastOrder) ? 1 : -1);
  });
  const summary = { total: list.length, vip: 0, repeat: 0, firstTimer: 0, inactive: 0, recent: 0, noOrders: 0, blocked: 0 };
  list.forEach(function (c) {
    c.segments.forEach(function (s) { if (summary[s] !== undefined) summary[s]++; });
  });
  const settings = getSettings();
  return {
    success: true,
    customers: list,
    summary: summary,
    rules: { vipMinSpent: settings.vipMinSpent, vipMinOrders: settings.vipMinOrders, inactiveDays: settings.inactiveDays }
  };
}

function customerCreate(body) {
  requirePerm("customers.edit");
  const phone = normalizePhone(body.phone);
  const email = str(body.email);
  const name = squash(clip(body.name, 80));
  if (name.length < 2) fail("Please enter the customer's name.");
  if (!phone && !email) fail("Enter a phone number or an email.");
  if (phone && !isBdMobile(phone)) fail("That phone number does not look right.");
  if (email && !isEmail(email)) fail("That email address does not look right.");
  return withLock(function () {
    const key = customerUpsert({
      phone: phone, email: email, name: name, address: clip(body.address, 400),
      area: clip(body.area, 100), source: "manual", force: true
    });
    if (body.note !== undefined && phone) {
      const existing = T.customerFlags.findBy("phone", phone);
      const record = { phone: phone, note: clip(body.note, 1000), updatedAt: nowStr() };
      if (existing) T.customerFlags.update(existing._row, record);
      else T.customerFlags.append(record);
    }
    logActivity("customer.create", key, name);
    return { success: true, id: key };
  });
}

function customerDelete(body) {
  requirePerm("customers.edit");
  const key = str(body.id).toLowerCase();
  if (!key) fail("Customer not found.", "not_found");
  return withLock(function () {
    syncCustomers();
    const row = T.customers.findBy("key", key);
    if (!row) fail("Customer not found.", "not_found");
    T.customers.update(row._row, { deleted: true, deletedAt: nowStr() });
    logActivity("customer.delete", key, row.name);
    return { success: true };
  });
}

function customerRestore(body) {
  requirePerm("customers.edit");
  const key = str(body.id).toLowerCase();
  return withLock(function () {
    const row = T.customers.findBy("key", key);
    if (!row) fail("Customer not found.", "not_found");
    T.customers.update(row._row, { deleted: false, deletedAt: "" });
    logActivity("customer.restore", key, row.name);
    return { success: true };
  });
}

/* ---------------------------------------------------------
   BROADCAST  -  an offer to a group of customers
   email    : sent from here (daily Gmail quota applies)
   whatsapp : a list of one-tap links (nothing is sent by itself)
--------------------------------------------------------- */
function broadcastTargets(body) {
  const all = customersBuild();
  const ids = listOf(body.ids).map(function (x) { return str(x).toLowerCase(); }).filter(Boolean);
  const segment = str(body.segment) || "all";
  let list;
  if (ids.length) {
    list = all.filter(function (c) { return ids.indexOf(c.id) !== -1; });
  } else if (segment === "all") {
    list = all;
  } else {
    list = all.filter(function (c) { return c.segments.indexOf(segment) !== -1; });
  }
  return list.filter(function (c) { return !c.blocked; });
}

function customerBroadcast(body) {
  requirePerm("customers.broadcast");
  const channel = str(body.channel) === "whatsapp" ? "whatsapp" : "email";
  const message = clip(body.message, 1500);
  const subject = clip(body.subject, 120);
  const settings = getSettings();
  const targets = broadcastTargets(body);
  const reachable = targets.filter(function (c) {
    return channel === "email" ? isEmail(c.email) : isBdMobile(c.phone);
  });
  const limited = reachable.slice(0, CONFIG.BROADCAST_MAX);
  const base = {
    success: true, channel: channel, selected: targets.length, reachable: reachable.length,
    willSend: limited.length, capped: reachable.length > limited.length
  };
  if (body.dryRun) {
    if (channel === "email") {
      try { base.quota = MailApp.getRemainingDailyQuota(); } catch (error) { base.quota = null; }
    }
    return base;
  }
  if (message.length < 5) fail("Please write the message.");
  if (channel === "email" && subject.length < 3) fail("Please write a subject.");
  if (!limited.length) fail("None of the selected customers can receive this message.");

  const vars = function (c) {
    return {
      name: (c.name || "").split(" ")[0] || "there",
      store: settings.storeName, siteUrl: settings.siteUrl, link: settings.siteUrl,
      coupon: str(body.coupon).toUpperCase()
    };
  };

  if (channel === "whatsapp") {
    const links = limited.map(function (c) {
      const text = fillTemplate(message, vars(c));
      return { id: c.id, name: c.name, phone: c.phone, text: text, url: buildWhatsAppUrl(c.whatsapp || c.phone, text) };
    });
    logActivity("customer.broadcast", "whatsapp", { count: links.length });
    return Object.assign(base, { links: links });
  }

  let sent = 0;
  let failed = 0;
  let stoppedForQuota = false;
  for (let i = 0; i < limited.length; i++) {
    const c = limited[i];
    const text = fillTemplate(message, vars(c));
    const html = emailShell(escapeHtml(subject),
      '<p style="font-size:15px;line-height:1.7;margin:0 0 14px">' + escapeHtml(text).replace(/\n/g, "<br>") + '</p>' +
      (settings.siteUrl ? '<p style="margin:18px 0 0"><a href="' + escapeHtml(settings.siteUrl) + '" style="background:#302936;color:#ffffff;text-decoration:none;padding:11px 22px;border-radius:999px;font-size:14px">Visit ' + escapeHtml(settings.storeName) + '</a></p>' : "") +
      '<p style="font-size:12px;color:#8a8091;margin:22px 0 0">You are getting this because you ordered from us. Reply "STOP" if you do not want offers by email.</p>',
      settings);
    const res = sendEmail({
      to: c.email, subject: subject, text: text + "\n\nReply STOP if you do not want offers by email.",
      html: html, event: "customer.broadcast", ref: "", replyTo: settings.email
    });
    if (res.ok) sent++;
    else {
      failed++;
      if (res.error === "quota") { stoppedForQuota = true; break; }
    }
  }
  logActivity("customer.broadcast", "email", { sent: sent, failed: failed });
  return Object.assign(base, { sent: sent, failed: failed, stoppedForQuota: stoppedForQuota });
}

/* =========================================================
   ABANDONED CARTS
   The storefront sends the bag once a visitor has typed a phone
   number or email at checkout and then goes quiet.
========================================================= */
function cartKeyFor(phone, email) {
  if (isBdMobile(phone)) return normalizePhone(phone);
  if (isEmail(email)) return str(email).toLowerCase();
  return "";
}

function cartSavePublic(body) {
  const settings = getSettings();
  if (!settings.abandonedCartsEnabled || settings.maintenanceMode || str(body.hp)) {
    return { success: true, skipped: true };
  }
  const phone = normalizePhone(body.phone);
  const email = str(body.email);
  const key = cartKeyFor(phone, email);
  if (!key) return { success: true, skipped: true };
  rateLimit("cartsave:" + key, 40, 3600, "Too many updates.");
  rateLimit("cartsave:all", 1500, 3600, "Busy.");

  const catalog = publicCatalog();
  const byId = {};
  catalog.products.forEach(function (p) { byId[p.id] = p; });
  const items = [];
  listOf(body.items).slice(0, 40).forEach(function (raw) {
    const p = byId[str(raw && raw.id)];
    if (!p || p.status === "inactive") return;
    const variant = str(raw.variantId) ? p.variants.filter(function (v) { return v.id === str(raw.variantId); })[0] : null;
    if (p.variants.length && !variant) return;
    const price = variant && variant.price !== null && variant.price !== undefined ? variant.price : p.price;
    items.push({
      id: p.id, variantId: variant ? variant.id : "", name: p.name, variant: variant ? variant.label : "",
      qty: Math.min(CONFIG.MAX_QTY_PER_LINE, Math.max(1, Math.floor(num(raw.qty, 1)))), price: price
    });
  });

  try {
    return withLock(function () {
      const existing = T.abandonedCarts.findBy("key", key);
      if (!items.length) {
        if (existing && existing.status === "open") T.abandonedCarts.remove(existing._row);
        return { success: true, cleared: true };
      }
      const total = items.reduce(function (s, i) { return s + i.price * i.qty; }, 0);
      const record = {
        name: clip(body.name, 80), phone: isBdMobile(phone) ? phone : "", email: isEmail(email) ? clip(email, 120) : "",
        items: items, total: total, updated: nowStr()
      };
      if (existing) {
        if (existing.status === "recovered" || existing.status === "dismissed") {
          record.status = "open";
          record.created = nowStr();
          record.contactedAt = "";
        }
        T.abandonedCarts.update(existing._row, record);
      } else {
        record.id = uid("ac_");
        record.key = key;
        record.created = nowStr();
        record.status = "open";
        T.abandonedCarts.append(record);
        if (T.abandonedCarts.open().getLastRow() > 2500) T.abandonedCarts.trimTo(2000);
      }
      return { success: true };
    }, 4000);
  } catch (error) {
    /* a busy shop must never slow checkout down */
    return { success: true, skipped: true };
  }
}

function markCartRecovered(phone, email, orderId) {
  const keys = [cartKeyFor(phone, ""), cartKeyFor("", email)].filter(Boolean);
  keys.forEach(function (key) {
    const row = T.abandonedCarts.findBy("key", key);
    if (row && (row.status === "open" || row.status === "contacted")) {
      T.abandonedCarts.update(row._row, { status: "recovered", note: "Order " + orderId, updated: nowStr() });
    }
  });
}

function cartItemsText(items) {
  return listOf(items).map(function (i) {
    return i.name + (i.variant ? " (" + i.variant + ")" : "") + " x" + i.qty;
  }).join(", ");
}

function abandonedList() {
  requirePerm("customers.view");
  const settings = getSettings();
  const minutes = Math.max(5, num(settings.abandonedMinutes, 60));
  let rows = T.abandonedCarts.readAll(true);

  /* tidy up old rows */
  const keep = rows.filter(function (r) {
    const days = ageMinutes(r.updated) / 1440;
    if (r.status === "recovered" || r.status === "dismissed") return days <= 7;
    return days <= CONFIG.ABANDONED_KEEP_DAYS;
  });
  if (keep.length !== rows.length && can("customers.edit")) {
    T.abandonedCarts.replaceAll(keep);
    rows = T.abandonedCarts.readAll(true);
  }

  const items = rows.map(function (r) {
    const age = ageMinutes(r.updated);
    const itemsText = cartItemsText(r.items);
    const link = settings.siteUrl ? settings.siteUrl + "/cart" : "";
    const text = fillTemplate(settings.abandonedTemplate, {
      name: (r.name || "").split(" ")[0] || "there", store: settings.storeName, items: itemsText, link: link
    });
    return {
      id: r.id, name: r.name, phone: r.phone, email: r.email, items: listOf(r.items), itemsText: itemsText,
      total: r.total, created: r.created, updated: r.updated, status: r.status, contactedAt: r.contactedAt,
      note: r.note, ageMinutes: age, abandoned: (r.status === "open" || r.status === "contacted") && age >= minutes,
      waUrl: r.phone ? buildWhatsAppUrl(r.phone, text) : "", message: text
    };
  }).sort(function (a, b) { return str(b.updated) > str(a.updated) ? 1 : -1; });

  const counts = { open: 0, contacted: 0, recovered: 0, dismissed: 0, abandoned: 0, value: 0 };
  items.forEach(function (i) {
    counts[i.status] = (counts[i.status] || 0) + 1;
    if (i.abandoned && i.status !== "contacted") { counts.abandoned++; counts.value += i.total; }
  });
  return { success: true, items: items, counts: counts, afterMinutes: minutes };
}

function abandonedUpdate(body) {
  requirePerm("customers.edit");
  return withLock(function () {
    const row = T.abandonedCarts.findBy("id", str(body.id));
    if (!row) fail("Cart not found.", "not_found");
    const patch = {};
    if (body.status !== undefined) {
      if (["open", "contacted", "dismissed", "recovered"].indexOf(str(body.status)) === -1) fail("Unknown status.");
      patch.status = str(body.status);
      if (patch.status === "contacted") patch.contactedAt = nowStr();
    }
    if (body.note !== undefined) patch.note = clip(body.note, 300);
    T.abandonedCarts.update(row._row, patch);
    return { success: true };
  });
}

function abandonedDelete(body) {
  requirePerm("customers.edit");
  const ids = listOf(body.ids).concat(body.id ? [body.id] : []).map(str).filter(Boolean);
  return withLock(function () {
    const wanted = {};
    ids.forEach(function (id) { wanted[id] = true; });
    const rows = T.abandonedCarts.readAll(true);
    const keep = rows.filter(function (r) { return !wanted[r.id]; });
    if (keep.length !== rows.length) T.abandonedCarts.replaceAll(keep);
    return { success: true, removed: rows.length - keep.length };
  });
}

/* =========================================================
   "TELL ME WHEN IT IS BACK"  -  stock alerts
========================================================= */
function stockNotifyPublic(body) {
  const settings = getSettings();
  if (!settings.stockAlertsEnabled) fail("Stock alerts are turned off right now.");
  if (str(body.hp)) fail("Could not save your request.");
  const phone = normalizePhone(body.phone);
  const email = str(body.email);
  if (!isBdMobile(phone) && !isEmail(email)) fail("Please enter a mobile number or an email so we can tell you.");
  if (email && !isEmail(email)) fail("That email address does not look right.");
  const contact = isBdMobile(phone) ? phone : email.toLowerCase();
  rateLimit("stockalert:" + contact, 10, 3600, "You have asked for several alerts already. Please try again later.");
  rateLimit("stockalert:all", 400, 3600);

  const productId = str(body.productId);
  const row = findProductRow(productId);
  if (!row) fail("Product not found.", "not_found");
  const p = productFromRow(row);
  if (p.visibility !== "visible" || p.status === "inactive") fail("This product is not available right now.");
  const variantId = str(body.variantId);
  let variant = null;
  if (p.variants.length) {
    variant = p.variants.filter(function (v) { return v.id === variantId; })[0];
    if (!variant) fail("Please choose an option first.");
  }
  const left = variant ? variant.stock : p.stock;
  if (left > 0) return { success: true, inStock: true };

  return withLock(function () {
    const dup = T.stockAlerts.find(function (a) {
      return a.productId === p.id && a.variantId === variantId && a.status === "waiting" &&
        ((isBdMobile(phone) && a.phone === phone) || (isEmail(email) && a.email.toLowerCase() === email.toLowerCase()));
    });
    if (!dup) {
      T.stockAlerts.append({
        id: uid("sa_"), productId: p.id, variantId: variantId, product: p.name,
        variantLabel: variant ? variant.label : "", name: clip(body.name, 80),
        phone: isBdMobile(phone) ? phone : "", email: isEmail(email) ? clip(email, 120) : "",
        created: nowStr(), status: "waiting", restocked: false
      });
      if (T.stockAlerts.open().getLastRow() > 3000) T.stockAlerts.trimTo(2500);
    }
    return { success: true, saved: true };
  });
}

/* a product (or one option of it) was sold out and now has stock again */
function markRestocked(productId, variantId) {
  const waiting = T.stockAlerts.filter(function (a) {
    return a.productId === str(productId) && a.status === "waiting" && !a.restocked &&
      (!a.variantId || a.variantId === str(variantId));
  });
  if (!waiting.length) return;
  const row = findProductRow(productId);
  if (!row) return;
  const p = productFromRow(row);
  if (p.visibility !== "visible" || p.status === "inactive") return;
  const settings = getSettings();
  const link = (settings.siteUrl || "") + "/product/" + encodeURIComponent(p.id);
  waiting.forEach(function (a) {
    const patch = { restocked: true };
    if (a.email) {
      const label = p.name + (a.variantLabel ? " (" + a.variantLabel + ")" : "");
      const first = (a.name || "").split(" ")[0] || "there";
      const html = emailShell("Back in stock",
        '<p style="font-size:15px;line-height:1.7;margin:0 0 14px">Hi ' + escapeHtml(first) + ', <strong>' + escapeHtml(label) +
        '</strong> is available again.</p><p style="margin:18px 0 0"><a href="' + escapeHtml(link) +
        '" style="background:#302936;color:#ffffff;text-decoration:none;padding:11px 22px;border-radius:999px;font-size:14px">Order now</a></p>',
        settings);
      const res = sendEmail({
        to: a.email, subject: label + " is back in stock", text: "Hi " + first + ", " + label + " is back in stock: " + link,
        html: html, event: "customer.restock", ref: p.id
      });
      if (res.ok) {
        patch.status = "notified";
        patch.notifiedAt = nowStr();
        patch.via = "email";
      }
    }
    T.stockAlerts.update(a._row, patch);
  });
  logActivity("stock.alerts", p.id, { count: waiting.length });
}

function stockAlertsList() {
  requirePerm("inventory.view");
  const settings = getSettings();
  const cache = {};
  const rows = T.stockAlerts.readAll(true).slice().reverse().map(function (a) {
    let stock = null;
    if (cache[a.productId] === undefined) {
      const row = findProductRow(a.productId);
      cache[a.productId] = row ? productFromRow(row) : false;
    }
    const p = cache[a.productId];
    if (p) {
      if (a.variantId) {
        const v = p.variants.filter(function (x) { return x.id === a.variantId; })[0];
        stock = v ? v.stock : null;
      } else {
        stock = p.stock;
      }
    }
    const link = (settings.siteUrl || "") + "/product/" + encodeURIComponent(a.productId);
    const text = fillTemplate(settings.restockTemplate, {
      name: (a.name || "").split(" ")[0] || "there", product: a.product + (a.variantLabel ? " (" + a.variantLabel + ")" : ""),
      store: settings.storeName, link: link
    });
    return {
      id: a.id, productId: a.productId, product: a.product, variantId: a.variantId, variantLabel: a.variantLabel,
      name: a.name, phone: a.phone, email: a.email, created: a.created, status: a.status,
      restocked: a.restocked, notifiedAt: a.notifiedAt, via: a.via, stock: stock,
      ready: a.status === "waiting" && (a.restocked || (stock !== null && stock > 0)),
      waUrl: a.phone ? buildWhatsAppUrl(a.phone, text) : ""
    };
  });
  const counts = { waiting: 0, ready: 0, notified: 0 };
  rows.forEach(function (r) {
    if (r.status === "waiting") counts.waiting++;
    if (r.ready) counts.ready++;
    if (r.status === "notified") counts.notified++;
  });
  return { success: true, items: rows, counts: counts };
}

function stockAlertUpdate(body) {
  requirePerm("inventory.adjust");
  const ids = listOf(body.ids).concat(body.id ? [body.id] : []).map(str).filter(Boolean);
  const status = str(body.status);
  if (["waiting", "notified", "dismissed"].indexOf(status) === -1) fail("Unknown status.");
  return withLock(function () {
    let changed = 0;
    ids.forEach(function (id) {
      const row = T.stockAlerts.findBy("id", id);
      if (!row) return;
      const patch = { status: status };
      if (status === "notified") { patch.notifiedAt = nowStr(); patch.via = row.via || "whatsapp"; }
      T.stockAlerts.update(row._row, patch);
      changed++;
    });
    return { success: true, changed: changed };
  });
}

function stockAlertDelete(body) {
  requirePerm("inventory.adjust");
  const ids = listOf(body.ids).concat(body.id ? [body.id] : []).map(str).filter(Boolean);
  return withLock(function () {
    const wanted = {};
    ids.forEach(function (id) { wanted[id] = true; });
    const rows = T.stockAlerts.readAll(true);
    const keep = rows.filter(function (r) { return !wanted[r.id]; });
    if (keep.length !== rows.length) T.stockAlerts.replaceAll(keep);
    return { success: true, removed: rows.length - keep.length };
  });
}

/* =========================================================
   PUBLIC HELPERS  -  bought-together, share/SEO data
========================================================= */
function togetherMap() {
  const hit = cacheGet("ps:together");
  if (hit !== null) return hit;
  const rows = T.orders.readAll();
  const pairs = {};
  rows.slice(-600).forEach(function (o) {
    if (boolOf(o.trashed, false) || CONFIG.DEAD_STATUSES.indexOf(o.status) !== -1) return;
    const seen = {};
    const ids = [];
    orderItems(o).forEach(function (i) {
      if (i.id && !seen[i.id]) { seen[i.id] = true; ids.push(i.id); }
    });
    if (ids.length < 2) return;
    ids.forEach(function (a) {
      ids.forEach(function (b) {
        if (a === b) return;
        pairs[a] = pairs[a] || {};
        pairs[a][b] = (pairs[a][b] || 0) + 1;
      });
    });
  });
  const map = {};
  Object.keys(pairs).forEach(function (a) {
    map[a] = Object.keys(pairs[a])
      .sort(function (x, y) { return pairs[a][y] - pairs[a][x]; })
      .slice(0, 8);
  });
  cachePut("ps:together", map, 3600);
  return map;
}

function togetherPublic() {
  const catalog = publicCatalog();
  const visible = {};
  catalog.products.forEach(function (p) { if (p.status !== "inactive") visible[p.id] = true; });
  const raw = togetherMap();
  const out = {};
  Object.keys(raw).forEach(function (a) {
    if (!visible[a]) return;
    const list = raw[a].filter(function (b) { return visible[b]; }).slice(0, 4);
    if (list.length) out[a] = list;
  });
  return { success: true, map: out };
}

function productMetaPublic(id) {
  const wanted = str(id);
  const p = publicCatalog().products.filter(function (x) { return x.id === wanted; })[0];
  if (!p) fail("Product not found.", "not_found");
  const settings = getSettings();
  return {
    success: true,
    product: {
      id: p.id, name: p.name, brand: p.brand, category: p.category,
      description: clip(p.description, 300), image: p.image, price: p.price, oldPrice: p.oldPrice,
      stock: p.stock, status: p.status
    },
    store: { name: settings.storeName, siteUrl: settings.siteUrl, logoUrl: settings.logoUrl }
  };
}

function sitemapPublic() {
  const catalog = publicCatalog();
  return {
    success: true,
    siteUrl: getSettings().siteUrl,
    products: catalog.products.filter(function (p) { return p.status !== "inactive"; }).map(function (p) { return p.id; }),
    categories: catalog.categories.filter(function (c) { return c.count > 0; }).map(function (c) { return c.name; })
  };
}
/* =========================================================
   COUPONS
========================================================= */
const COUPON_TYPES = ["percent", "fixed", "shipping"];

function couponView(row) {
  return {
    code: row.code, type: row.type, value: row.value, minOrder: row.minOrder,
    maxDiscount: row.maxDiscount, starts: row.starts, expires: row.expires,
    limit: row.limit, perCustomer: row.perCustomer, used: row.used,
    active: row.active, description: row.description, created: row.created
  };
}

function findCoupon(code) {
  return T.coupons.findBy("code", str(code).toUpperCase(), true);
}

/* returns {coupon, discount, freeShipping} or throws a friendly error */
function couponCheck(code, subtotal, phone, orderRows) {
  const clean = str(code).toUpperCase();
  if (!clean) fail("Enter a coupon code.");
  const c = findCoupon(clean);
  if (!c || !c.active) fail("That coupon code is not valid.", "coupon");
  const today = todayStr();
  if (c.starts && today < c.starts) fail("This coupon is not active yet.", "coupon");
  if (c.expires && today > c.expires) fail("This coupon has expired.", "coupon");
  if (c.limit > 0 && c.used >= c.limit) fail("This coupon has been fully used.", "coupon");
  if (c.minOrder > 0 && subtotal < c.minOrder) {
    fail("Add " + fmtMoney(c.minOrder - subtotal) + " more to use this coupon (minimum " + fmtMoney(c.minOrder) + ").", "coupon");
  }
  if (c.perCustomer > 0 && phone) {
    const rows = orderRows || T.orders.readAll();
    const mine = rows.filter(function (r) {
      return r.phone === normalizePhone(phone) && str(r.coupon).toUpperCase() === c.code.toUpperCase() &&
        CONFIG.DEAD_STATUSES.indexOf(r.status) === -1 && !boolOf(r.trashed, false);
    }).length;
    if (mine >= c.perCustomer) fail("You have already used this coupon.", "coupon");
  }
  let discount = 0;
  let freeShipping = false;
  if (c.type === "percent") {
    discount = Math.floor(subtotal * Math.min(c.value, 100) / 100);
    if (c.maxDiscount > 0) discount = Math.min(discount, c.maxDiscount);
  } else if (c.type === "fixed") {
    discount = Math.min(taka(c.value), subtotal);
  } else {
    freeShipping = true;
  }
  return { coupon: c, discount: Math.max(0, discount), freeShipping: freeShipping };
}

function couponAdjustUsed(code, delta) {
  const c = findCoupon(code);
  if (!c) return;
  T.coupons.update(c._row, { used: Math.max(0, c.used + delta) });
}

function couponValidatePublic(body) {
  rateLimit("coupon:" + normalizePhone(body.phone || "x"), 20, 600, "Too many coupon attempts. Please wait a few minutes.");
  rateLimit("coupon:all", 400, 600);
  const items = resolveOrderItems(body.items, false);
  const subtotal = itemsSubtotal(items);
  const check = couponCheck(body.code, subtotal, body.phone, null);
  return {
    success: true,
    code: check.coupon.code,
    type: check.coupon.type,
    discount: check.discount,
    freeShipping: check.freeShipping,
    description: check.coupon.description
  };
}

function couponsAdminList() {
  requirePerm("coupons.manage");
  return { success: true, coupons: T.coupons.readAll(true).map(couponView).reverse() };
}

function couponSave(body) {
  requirePerm("coupons.manage");
  const c = body.coupon || {};
  const code = str(c.code).toUpperCase().replace(/\s+/g, "");
  if (!/^[A-Z0-9_-]{3,24}$/.test(code)) fail("Coupon code must be 3-24 letters or numbers.");
  const type = str(c.type);
  if (COUPON_TYPES.indexOf(type) === -1) fail("Choose percent, fixed or free shipping.");
  const value = num(c.value, 0);
  if (type === "percent" && (value <= 0 || value > 100)) fail("Percent must be between 1 and 100.");
  if (type === "fixed" && value <= 0) fail("Discount amount must be more than 0.");
  const starts = clip(c.starts, 10);
  const expires = clip(c.expires, 10);
  [starts, expires].forEach(function (d) { if (d && !parseDay(d)) fail("Dates must look like 2026-12-31."); });
  if (starts && expires && starts > expires) fail("The start date is after the end date.");
  return withLock(function () {
    const original = str(c.originalCode).toUpperCase();
    const clash = findCoupon(code);
    if (clash && original !== code) fail("A coupon with this code already exists.");
    const existing = original ? findCoupon(original) : null;
    const record = {
      code: code, type: type, value: type === "shipping" ? 0 : value,
      minOrder: Math.max(0, taka(c.minOrder)), maxDiscount: Math.max(0, taka(c.maxDiscount)),
      starts: starts, expires: expires, limit: Math.max(0, Math.floor(num(c.limit, 0))),
      perCustomer: Math.max(0, Math.floor(num(c.perCustomer, 0))),
      active: boolOf(c.active, true), description: clip(c.description, 200)
    };
    if (existing) {
      T.coupons.update(existing._row, record);
    } else {
      record.used = 0;
      record.created = nowStr();
      T.coupons.append(record);
    }
    logActivity(existing ? "coupon.update" : "coupon.create", code, type + " " + value);
    return { success: true };
  });
}

function couponDelete(body) {
  requirePerm("coupons.manage");
  return withLock(function () {
    const c = findCoupon(body.code);
    if (!c) fail("Coupon not found.", "not_found");
    T.coupons.remove(c._row);
    logActivity("coupon.delete", c.code, "");
    return { success: true };
  });
}

/* =========================================================
   REVIEWS
========================================================= */
function reviewView(r, admin) {
  const out = {
    id: r.id, productId: r.productId, name: r.name, rating: r.rating, title: r.title,
    body: r.body, verified: r.verified, reply: r.reply, created: r.created,
    photos: listOf(r.photos).map(str).filter(Boolean)
  };
  if (admin) { out.status = r.status; out.customerId = r.customerId; }
  return out;
}

function shortName(name) {
  const parts = squash(name).split(" ");
  if (parts.length < 2) return parts[0] || "Customer";
  return parts[0] + " " + parts[parts.length - 1].charAt(0) + ".";
}

function reviewsPublicFor(productId) {
  const rows = T.reviews.filter(function (r) { return r.productId === str(productId) && r.status === "approved"; });
  const list = rows.map(function (r) { const v = reviewView(r, false); v.name = shortName(r.name); return v; }).reverse();
  const avg = rows.length ? rows.reduce(function (s, r) { return s + r.rating; }, 0) / rows.length : 0;
  return { success: true, reviews: list, count: rows.length, average: Math.round(avg * 10) / 10 };
}

function reviewsFeatured() {
  return cached("reviews", function () {
    return T.reviews.filter(function (r) { return r.status === "approved" && r.rating >= 4 && r.body; })
      .slice(-12).reverse().slice(0, 6)
      .map(function (r) { const v = reviewView(r, false); v.name = shortName(r.name); return v; });
  });
}

function reviewSubmitPublic(body) {
  const settings = getSettings();
  if (!settings.reviewsEnabled) fail("Reviews are turned off right now.");
  if (str(body.hp)) fail("Your review could not be sent.");
  const account = requireCustomer(body.customerToken);
  rateLimit("review:" + account.id, 6, 3600, "You are sending reviews too fast. Please wait a while.");
  const rating = Math.round(num(body.rating, 0));
  if (rating < 1 || rating > 5) fail("Please choose a star rating.");
  const text = clip(body.body, 1200);
  if (text.length < 3) fail("Please write a few words about the product.");
  const productId = str(body.productId);
  const row = findProductRow(productId);
  if (!row) fail("Product not found.", "not_found");
  const wantsPhotos = listOf(body.photos).length > 0;
  if (wantsPhotos && !settings.reviewPhotosEnabled) fail("Review photos are turned off right now.");

  return withLock(function () {
    const photos = wantsPhotos ? saveReviewPhotos(body.photos, row.name) : null;
    const verified = T.orders.filter(function (o) {
      return (o.customerId === account.id || o.phone === account.phone) &&
        CONFIG.DEAD_STATUSES.indexOf(o.status) === -1 && !boolOf(o.trashed, false) &&
        orderItems(o).some(function (i) { return i.id === productId; });
    }).length > 0;
    const existing = T.reviews.find(function (r) { return r.productId === productId && r.customerId === account.id; });
    const status = settings.reviewsAutoApprove ? "approved" : "pending";
    const record = {
      productId: productId, name: account.name, customerId: account.id, rating: rating,
      title: clip(body.title, 80), body: text, status: status, verified: verified
    };
    if (photos) record.photos = photos;
    if (existing) {
      if (photos) trashReviewPhotos(existing.photos);
      T.reviews.update(existing._row, record);
    } else {
      record.id = uid("r_");
      record.created = nowStr();
      record.reply = "";
      if (!photos) record.photos = [];
      T.reviews.append(record);
    }
    if (status === "approved") { recomputeProductRating(productId); bumpVersion("reviews"); }
    notifyAdminEvent("review", "New review (" + rating + "/5)", row.name + ": " + text.slice(0, 120));
    return { success: true, status: status };
  });
}

function reviewsAdminList(body) {
  requirePerm("reviews.moderate");
  const status = str(body && body.status);
  const names = {};
  T.products.readAll().forEach(function (p) { names[p.id] = p.name; });
  let rows = T.reviews.readAll(true);
  if (status) rows = rows.filter(function (r) { return r.status === status; });
  return {
    success: true,
    reviews: rows.reverse().map(function (r) { const v = reviewView(r, true); v.product = names[r.productId] || r.productId; return v; })
  };
}

function reviewModerate(body) {
  requirePerm("reviews.moderate");
  const status = str(body.status);
  if (["pending", "approved", "rejected"].indexOf(status) === -1) fail("Unknown review status.");
  return withLock(function () {
    const r = T.reviews.findBy("id", str(body.id));
    if (!r) fail("Review not found.", "not_found");
    const patch = { status: status };
    if (body.reply !== undefined) patch.reply = clip(body.reply, 600);
    T.reviews.update(r._row, patch);
    recomputeProductRating(r.productId);
    bumpVersion("reviews");
    logActivity("review." + status, r.id, "");
    return { success: true };
  });
}

function reviewDelete(body) {
  requirePerm("reviews.moderate");
  return withLock(function () {
    const r = T.reviews.findBy("id", str(body.id));
    if (!r) fail("Review not found.", "not_found");
    trashReviewPhotos(r.photos);
    T.reviews.remove(r._row);
    bumpVersion("reviews");
    logActivity("review.delete", r.id, "");
    return { success: true };
  });
}

/* =========================================================
   CONTACT MESSAGES
========================================================= */
function contactPublic(body) {
  if (str(body.hp)) fail("Your message could not be sent.");
  const name = squash(clip(body.name, 80));
  const phone = normalizePhone(body.phone);
  const email = str(body.email);
  const message = clip(body.message, 2000);
  if (name.length < 2) fail("Please enter your name.");
  if (!isBdMobile(phone) && !isEmail(email)) fail("Please enter a mobile number or an email so we can reply.");
  if (message.length < 5) fail("Please write your message.");
  rateLimit("contact:" + (phone || email), 4, 3600, "You have sent several messages already. We will reply soon!");
  rateLimit("contact:all", 100, 3600);
  const id = uid("m_");
  T.messages.append({ id: id, time: nowStr(), name: name, phone: isBdMobile(phone) ? phone : "", email: isEmail(email) ? email : "", message: message, status: "new", note: "" });
  notifyAdminEvent("message", "New message from " + name, message.slice(0, 300) + (phone ? "\nPhone: " + phone : ""));
  return { success: true };
}

function messagesAdminList() {
  requirePerm("messages.manage");
  return { success: true, messages: T.messages.readAll(true).reverse() };
}

function messageUpdate(body) {
  requirePerm("messages.manage");
  return withLock(function () {
    const m = T.messages.findBy("id", str(body.id));
    if (!m) fail("Message not found.", "not_found");
    const patch = {};
    if (body.status !== undefined) {
      if (["new", "read", "replied"].indexOf(body.status) === -1) fail("Unknown status.");
      patch.status = body.status;
    }
    if (body.note !== undefined) patch.note = clip(body.note, 600);
    T.messages.update(m._row, patch);
    return { success: true };
  });
}

function messageDelete(body) {
  requirePerm("messages.manage");
  return withLock(function () {
    const m = T.messages.findBy("id", str(body.id));
    if (!m) fail("Message not found.", "not_found");
    T.messages.remove(m._row);
    logActivity("message.delete", m.id, "");
    return { success: true };
  });
}

/* =========================================================
   CUSTOMER ACCOUNTS
========================================================= */
function accountView(a) {
  return {
    id: a.id, name: a.name, phone: a.phone, email: a.email,
    addresses: listOf(a.addresses), wishlist: listOf(a.wishlist), created: a.created
  };
}

function requireAccountsEnabled() {
  if (!getSettings().accountsEnabled) fail("Customer accounts are turned off right now.");
}

function cleanAddresses(list) {
  return listOf(list).slice(0, 5).map(function (a) {
    return {
      label: clip(a && a.label, 30) || "Home",
      name: clip(a && a.name, 80),
      phone: normalizePhone(a && a.phone),
      address: clip(a && a.address, 400),
      area: clip(a && a.area, 100),
      zoneId: clip(a && a.zoneId, 40)
    };
  }).filter(function (a) { return a.address; });
}

function customerRegister(body) {
  requireAccountsEnabled();
  if (str(body.hp)) fail("Could not create the account.");
  const name = squash(clip(body.name, 80));
  const phone = normalizePhone(body.phone);
  const email = str(body.email);
  const password = String(body.password || "");
  if (name.length < 2) fail("Please enter your name.");
  if (!isBdMobile(phone)) fail("Please enter a valid Bangladeshi mobile number.");
  if (email && !isEmail(email)) fail("That email address does not look right.");
  if (password.length < 8) fail("Password must be at least 8 characters.");
  rateLimit("register:" + phone, 4, 3600);
  rateLimit("register:all", 120, 3600);
  return withLock(function () {
    if (T.accounts.findBy("phone", phone)) {
      fail("An account with this phone number already exists. Please log in.", "exists");
    }
    const account = {
      id: uid("a_"), name: name, phone: phone, email: clip(email, 120),
      hash: makePasswordHash(password), addresses: [], wishlist: [],
      sessionVersion: 1, created: nowStr(), lastLogin: nowStr(), disabled: false
    };
    T.accounts.append(account);
    const issued = issueCustomerToken(account);
    return { success: true, token: issued.token, expiresAt: issued.expiresAt, account: accountView(account) };
  });
}

function customerLogin(body) {
  requireAccountsEnabled();
  const phone = normalizePhone(body.phone);
  const password = String(body.password || "");
  if (!phone || !password) fail("Enter your phone number and password.");
  rateCheck("clogin:" + phone, 8, "Too many login attempts. Please wait 10 minutes.");
  rateCheck("clogin:all", 200);
  const account = T.accounts.findBy("phone", phone);
  if (!account || account.disabled || !checkPasswordHash(password, account.hash)) {
    rateHit("clogin:" + phone, 600);
    rateHit("clogin:all", 600);
    fail("Phone number or password is incorrect.", "auth");
  }
  rateReset("clogin:" + phone);
  T.accounts.update(account._row, { lastLogin: nowStr() });
  const issued = issueCustomerToken(account);
  return { success: true, token: issued.token, expiresAt: issued.expiresAt, account: accountView(account) };
}

function customerMe(body) {
  const account = requireCustomer(body.customerToken);
  return { success: true, account: accountView(account) };
}

function customerUpdate(body) {
  const account = requireCustomer(body.customerToken);
  return withLock(function () {
    const patch = {};
    if (body.name !== undefined) {
      const name = squash(clip(body.name, 80));
      if (name.length < 2) fail("Please enter your name.");
      patch.name = name;
    }
    if (body.email !== undefined) {
      const email = str(body.email);
      if (email && !isEmail(email)) fail("That email address does not look right.");
      patch.email = clip(email, 120);
    }
    if (body.addresses !== undefined) patch.addresses = cleanAddresses(body.addresses);
    if (body.newPassword) {
      if (!checkPasswordHash(String(body.currentPassword || ""), account.hash)) fail("Current password is incorrect.");
      if (String(body.newPassword).length < 8) fail("New password must be at least 8 characters.");
      patch.hash = makePasswordHash(String(body.newPassword));
      patch.sessionVersion = Number(account.sessionVersion || 1) + 1;
    }
    T.accounts.update(account._row, patch);
    const updated = Object.assign({}, account, patch);
    const out = { success: true, account: accountView(updated) };
    if (patch.sessionVersion) {
      const issued = issueCustomerToken(updated);
      out.token = issued.token;
      out.expiresAt = issued.expiresAt;
    }
    return out;
  });
}

function customerWishlist(body) {
  const account = requireCustomer(body.customerToken);
  const ids = listOf(body.ids).map(str).filter(Boolean).slice(0, 200);
  T.accounts.update(account._row, { wishlist: ids });
  return { success: true, ids: ids };
}

function customerOrders(body) {
  const account = requireCustomer(body.customerToken);
  const list = T.orders.filter(function (o) {
    return o.customerId === account.id && !boolOf(o.trashed, false);
  }).map(function (o) { return customerSafeOrder(orderView(o)); }).reverse();
  return { success: true, orders: list };
}

function customerClaimOrder(body) {
  const account = requireCustomer(body.customerToken);
  const id = str(body.orderId).toUpperCase();
  rateLimit("claim:" + account.id, 10, 600);
  return withLock(function () {
    const row = findOrderRow(id);
    const phone = normalizePhone(body.phone);
    if (!row || boolOf(row.trashed, false) || !phone || (phone !== row.phone && phone !== row.whatsapp)) {
      fail("We could not find an order with those details.", "not_found");
    }
    if (row.customerId && row.customerId !== account.id) {
      fail("This order is already linked to another account.");
    }
    T.orders.update(row._row, { customerId: account.id });
    return { success: true, order: customerSafeOrder(orderView(Object.assign({}, row, { customerId: account.id }))) };
  });
}

function customerForgot(body) {
  requireAccountsEnabled();
  const phone = normalizePhone(body.phone);
  rateLimit("forgot:" + phone, 3, 1800, "Please wait a while before asking for another code.");
  rateLimit("forgot:all", 60, 1800);
  const generic = { success: true, message: "If this number has an email on file, we have sent a reset code to it. Otherwise please message us on WhatsApp." };
  const account = T.accounts.findBy("phone", phone);
  if (!account || !account.email || account.disabled) return generic;
  const code = randomDigits(6);
  T.accounts.update(account._row, {
    resetHash: sha256Hex(account.id + ":" + code),
    resetExpires: new Date().getTime() + 15 * 60000
  });
  sendEmail({
    to: account.email,
    subject: "Your " + getSettings().storeName + " password reset code",
    text: "Your password reset code is " + code + ". It works for 15 minutes. If you did not ask for it, you can ignore this email.",
    event: "password.reset", ref: account.id
  });
  return generic;
}

function customerReset(body) {
  requireAccountsEnabled();
  const phone = normalizePhone(body.phone);
  rateLimit("reset:" + phone, 6, 1800, "Too many attempts. Please wait a while.");
  const password = String(body.newPassword || "");
  if (password.length < 8) fail("New password must be at least 8 characters.");
  return withLock(function () {
    const account = T.accounts.findBy("phone", phone);
    const bad = "That code is not correct or has expired.";
    if (!account || !account.resetHash || account.resetExpires < new Date().getTime()) fail(bad);
    if (!constantTimeEquals(sha256Hex(account.id + ":" + str(body.code)), account.resetHash)) fail(bad);
    T.accounts.update(account._row, {
      hash: makePasswordHash(password), resetHash: "", resetExpires: 0,
      sessionVersion: Number(account.sessionVersion || 1) + 1
    });
    return { success: true, message: "Password updated. You can log in now." };
  });
}

/* admin side of accounts */
function accountsAdminList() {
  requirePerm("customers.view");
  return {
    success: true,
    accounts: T.accounts.readAll(true).map(function (a) {
      return { id: a.id, name: a.name, phone: a.phone, email: a.email, created: a.created, lastLogin: a.lastLogin, disabled: a.disabled };
    }).reverse()
  };
}

function accountAdminAction(body) {
  requirePerm("customers.edit");
  return withLock(function () {
    const account = T.accounts.findBy("id", str(body.id)) || T.accounts.findBy("phone", normalizePhone(body.phone));
    if (!account) fail("Account not found.", "not_found");
    const action = str(body.op);
    if (action === "disable" || action === "enable") {
      T.accounts.update(account._row, { disabled: action === "disable", sessionVersion: Number(account.sessionVersion || 1) + 1 });
    } else if (action === "resetPassword") {
      const temp = "ps" + randomDigits(6);
      T.accounts.update(account._row, { hash: makePasswordHash(temp), sessionVersion: Number(account.sessionVersion || 1) + 1 });
      logActivity("account.reset", account.phone, "");
      return { success: true, tempPassword: temp };
    } else {
      fail("Unknown action.");
    }
    logActivity("account." + action, account.phone, "");
    return { success: true };
  });
}
/* =========================================================
   NOTIFICATIONS
   Admin alerts : email  +  one chat channel
                  (CallMeBot WhatsApp | Telegram | Meta WhatsApp Cloud API)
   Customer     : confirmation / status email, and WhatsApp
                  either by a one-tap button (wa.me) or automatically
                  (only possible with the Meta Cloud API).
   Secrets live in Script Properties (see SECRET_KEYS).
========================================================= */

function logNotify(channel, to, event, ref, status, detail) {
  try {
    T.notifyLog.append({
      time: nowStr(), channel: channel, to: clip(to, 120), event: event,
      ref: ref || "", status: status, detail: clip(detail, 400)
    });
    if (T.notifyLog.open().getLastRow() > 3000) T.notifyLog.trimTo(2500);
  } catch (error) {
    console.error("notify log failed: " + error);
  }
}

/* ---------------------------------------------------------
   EMAIL
--------------------------------------------------------- */
function sendEmail(opts) {
  const to = str(opts.to);
  if (!to) return { ok: false, error: "no recipient" };
  try {
    if (MailApp.getRemainingDailyQuota() < 1) {
      logNotify("email", to, opts.event || "email", opts.ref, "skipped", "Daily email quota is used up");
      return { ok: false, error: "quota" };
    }
    const settings = getSettings();
    const mail = {
      to: to,
      subject: opts.subject,
      body: opts.text || "",
      name: settings.emailSenderName || settings.storeName
    };
    if (opts.html) mail.htmlBody = opts.html;
    if (opts.replyTo) mail.replyTo = opts.replyTo;
    MailApp.sendEmail(mail);
    logNotify("email", to, opts.event || "email", opts.ref, "sent", opts.subject);
    return { ok: true };
  } catch (error) {
    logNotify("email", to, opts.event || "email", opts.ref, "failed", error && error.message);
    return { ok: false, error: error && error.message ? error.message : "email failed" };
  }
}

function emailShell(heading, innerHtml, settings) {
  const store = escapeHtml(settings.storeName);
  return '<div style="background:#fffdf9;padding:24px 12px;font-family:Arial,Helvetica,sans-serif;color:#302b35">' +
    '<div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #eadff0;border-radius:18px;overflow:hidden">' +
    '<div style="background:#302936;color:#ffffff;padding:22px 26px;text-align:center">' +
    '<div style="font-family:Georgia,serif;font-size:22px;letter-spacing:.04em">' + store + '</div>' +
    '<div style="font-size:11px;letter-spacing:.22em;color:#d9c5df;margin-top:4px">' + escapeHtml((settings.tagline || "").toUpperCase()) + '</div></div>' +
    '<div style="padding:26px">' +
    '<h2 style="font-family:Georgia,serif;font-weight:normal;font-size:24px;margin:0 0 12px">' + heading + '</h2>' +
    innerHtml +
    '</div>' +
    '<div style="padding:16px 26px;background:#faf6fb;color:#817682;font-size:12px;text-align:center">' +
    store + (settings.phone ? " &middot; " + escapeHtml(settings.phone) : "") + '</div></div></div>';
}

function orderTableHtml(view) {
  const rows = view.items.length
    ? view.items.map(function (i) {
      return '<tr><td style="padding:6px 0;border-bottom:1px solid #f0e8f3">' + escapeHtml(i.name) +
        (i.variant ? ' <span style="color:#817682">(' + escapeHtml(i.variant) + ')</span>' : '') +
        ' &times; ' + i.qty + '</td><td style="padding:6px 0;border-bottom:1px solid #f0e8f3;text-align:right">' +
        fmtMoney(i.price * i.qty) + '</td></tr>';
    }).join("")
    : '<tr><td style="padding:6px 0">' + escapeHtml(view.products) + '</td><td></td></tr>';
  const line = function (label, value) {
    return '<tr><td style="padding:3px 0;color:#817682">' + label + '</td><td style="text-align:right">' + value + '</td></tr>';
  };
  let totals = "";
  if (view.items.length) {
    totals += line("Subtotal", fmtMoney(view.subtotal));
    if (view.discount > 0) totals += line("Discount" + (view.coupon ? " (" + escapeHtml(view.coupon) + ")" : ""), "-" + fmtMoney(view.discount));
    totals += line("Delivery", view.deliveryCharge > 0 ? fmtMoney(view.deliveryCharge) : "Free");
  }
  totals += '<tr><td style="padding-top:8px;font-weight:bold">Total</td><td style="padding-top:8px;text-align:right;font-weight:bold;font-size:18px">' + fmtMoney(view.total) + '</td></tr>';
  return '<table style="width:100%;border-collapse:collapse;font-size:14px">' + rows + '</table>' +
    '<table style="width:100%;border-collapse:collapse;font-size:14px;margin-top:10px">' + totals + '</table>';
}

function customerOrderEmail(view, kind, extraMessage) {
  const settings = getSettings();
  const first = escapeHtml((view.name || "").split(" ")[0] || "there");
  const headings = {
    confirmation: "Thank you, " + first + "!",
    status: "Update on your order"
  };
  const intro = kind === "confirmation"
    ? "We have received your order <b>" + escapeHtml(view.orderId) + "</b>. We will contact you shortly to confirm it."
    : "Your order <b>" + escapeHtml(view.orderId) + "</b> is now <b>" + escapeHtml(view.status) + "</b>." +
      (extraMessage ? "<br><br>" + escapeHtml(extraMessage) : "");
  const url = trackUrl(view);
  const body = '<p style="font-size:14px;line-height:1.6;margin:0 0 16px">' + intro + '</p>' +
    orderTableHtml(view) +
    '<p style="font-size:13px;color:#817682;margin:16px 0 4px">Deliver to</p>' +
    '<p style="font-size:14px;margin:0">' + escapeHtml(view.name) + '<br>' + escapeHtml(view.address) +
    (view.area ? ", " + escapeHtml(view.area) : "") + '<br>' + escapeHtml(view.phone) + '</p>' +
    '<p style="margin:22px 0 0;text-align:center"><a href="' + escapeHtml(url) + '" style="background:#9c82aa;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:999px;font-size:14px;display:inline-block">Track your order</a></p>';
  const text = (kind === "confirmation"
    ? "Thank you! We received your order " + view.orderId + "."
    : "Your order " + view.orderId + " is now " + view.status + ".") +
    (extraMessage ? "\n" + extraMessage : "") +
    "\nTotal: " + fmtMoney(view.total) + "\nTrack: " + url + "\n- " + settings.storeName;
  return {
    subject: (kind === "confirmation" ? "Order received " : "Order " + view.status + " ") + view.orderId + " - " + settings.storeName,
    html: emailShell(headings[kind], body, settings),
    text: text
  };
}

function sendCustomerOrderEmail(view, kind, extraMessage) {
  const settings = getSettings();
  if (!settings.customerEmailEnabled || !view.email || !isEmail(view.email)) return false;
  const mail = customerOrderEmail(view, kind, extraMessage);
  const res = sendEmail({
    to: view.email, subject: mail.subject, html: mail.html, text: mail.text,
    replyTo: settings.email, event: "customer." + kind, ref: view.orderId
  });
  return res.ok;
}

/* ---------------------------------------------------------
   CHAT CHANNELS  (admin alerts)
--------------------------------------------------------- */
function fetchJson(url, options) {
  const res = UrlFetchApp.fetch(url, Object.assign({ muteHttpExceptions: true }, options || {}));
  const code = res.getResponseCode();
  const text = res.getContentText();
  return { ok: code >= 200 && code < 300, code: code, text: text };
}

function metaText(text) {
  /* template parameters may not contain new lines, tabs or long runs of spaces */
  return String(text).replace(/[\r\n\t]+/g, " | ").replace(/ {4,}/g, "   ").slice(0, 900);
}

function sendMetaTemplate(toNumber, templateName, params, event, ref) {
  const token = getSecret("META_WA_TOKEN");
  const phoneId = getSecret("META_WA_PHONE_ID");
  const lang = getSecret("META_WA_LANG") || "en";
  if (!token || !phoneId || !templateName) return { ok: false, error: "Meta WhatsApp is not fully set up" };
  const payload = {
    messaging_product: "whatsapp",
    to: phoneIntl(toNumber),
    type: "template",
    template: {
      name: templateName,
      language: { code: lang },
      components: [{ type: "body", parameters: params.map(function (p) { return { type: "text", text: metaText(p) }; }) }]
    }
  };
  const res = fetchJson("https://graph.facebook.com/v20.0/" + encodeURIComponent(phoneId) + "/messages", {
    method: "post",
    contentType: "application/json",
    headers: { Authorization: "Bearer " + token },
    payload: JSON.stringify(payload)
  });
  logNotify("meta", toNumber, event, ref, res.ok ? "sent" : "failed", res.ok ? "" : res.text.slice(0, 300));
  return { ok: res.ok, error: res.ok ? "" : res.text.slice(0, 200) };
}

function sendAdminChannel(text, event, ref) {
  const settings = getSettings();
  const channel = settings.notifyChannel;
  if (channel === "none" || !channel) return { ok: false, skipped: true };
  try {
    if (channel === "callmebot") {
      const key = getSecret("CALLMEBOT_APIKEY");
      const phone = phoneIntl(settings.notifyPhone);
      if (!key || !phone) return { ok: false, error: "CallMeBot number or API key is missing" };
      const url = "https://api.callmebot.com/whatsapp.php?phone=" + encodeURIComponent("+" + phone) +
        "&text=" + encodeURIComponent(text) + "&apikey=" + encodeURIComponent(key);
      const res = fetchJson(url, { method: "get" });
      logNotify("callmebot", settings.notifyPhone, event, ref, res.ok ? "sent" : "failed", res.ok ? "" : res.text.replace(/<[^>]+>/g, " ").slice(0, 300));
      return { ok: res.ok, error: res.ok ? "" : "CallMeBot answered " + res.code };
    }
    if (channel === "telegram") {
      const token = getSecret("TELEGRAM_BOT_TOKEN");
      const chat = getSecret("TELEGRAM_CHAT_ID");
      if (!token || !chat) return { ok: false, error: "Telegram bot token or chat ID is missing" };
      const res = fetchJson("https://api.telegram.org/bot" + token + "/sendMessage", {
        method: "post", contentType: "application/json",
        payload: JSON.stringify({ chat_id: chat, text: text, disable_web_page_preview: true })
      });
      logNotify("telegram", chat, event, ref, res.ok ? "sent" : "failed", res.ok ? "" : res.text.slice(0, 300));
      return { ok: res.ok, error: res.ok ? "" : "Telegram answered " + res.code };
    }
    if (channel === "meta") {
      return sendMetaTemplate(settings.notifyPhone, getSecret("META_WA_TEMPLATE_ADMIN"), [text], event, ref);
    }
  } catch (error) {
    logNotify(channel, settings.notifyPhone, event, ref, "failed", error && error.message);
    return { ok: false, error: error && error.message ? error.message : "failed" };
  }
  return { ok: false, error: "Unknown channel" };
}

/* kind: new_order | low_stock | message | review | test */
function notifyAdminEvent(kind, subject, body, ref) {
  const settings = getSettings();
  const result = { email: null, channel: null };
  try {
    if (settings.notifyEmailEnabled && settings.notifyEmailTo) {
      result.email = sendEmail({
        to: settings.notifyEmailTo,
        subject: "[" + settings.storeName + "] " + subject,
        text: body + "\n\n" + (settings.siteUrl ? settings.siteUrl + "/admin" : ""),
        event: "admin." + kind, ref: ref
      });
    }
  } catch (error) {
    console.error("admin email failed: " + error);
  }
  if (kind === "new_order" || kind === "low_stock" || kind === "test") {
    try {
      result.channel = sendAdminChannel(subject + "\n" + body, "admin." + kind, ref);
    } catch (error) {
      console.error("admin channel failed: " + error);
    }
  }
  return result;
}

/* ---------------------------------------------------------
   ORDER EVENTS
--------------------------------------------------------- */
function adminOrderSummary(view) {
  const lines = [
    "Order " + view.orderId + " - " + fmtMoney(view.total) + " (" + view.payment + ")",
    view.name + " - " + view.phone,
    view.items.length ? itemsText(view.items) : view.products,
    [view.area, view.address].filter(Boolean).join(", ")
  ];
  if (view.coupon) lines.push("Coupon " + view.coupon + " (-" + fmtMoney(view.discount) + ")");
  if (view.payRef) lines.push("bKash: " + view.payRef);
  if (view.note) lines.push("Note: " + view.note);
  return lines.join("\n");
}

function notifyNewOrder(view) {
  return notifyAdminEvent("new_order", "New order " + view.orderId, adminOrderSummary(view), view.orderId);
}

function sendLowStockAlert(items) {
  if (!items || !items.length) return;
  const settings = getSettings();
  if (!settings.notifyOnLowStock) return;
  notifyAdminEvent("low_stock", "Low stock", items.map(function (i) { return i.name + ": " + i.stock + " left"; }).join("\n"));
}

function afterOrderPlaced(view, lowAlerts) {
  const settings = getSettings();
  try { if (settings.notifyOnNewOrder) notifyNewOrder(view); } catch (error) { console.error(error); }
  try { sendCustomerOrderEmail(view, "confirmation"); } catch (error) { console.error(error); }
  try {
    if (settings.customerWhatsappMode === "auto" && metaCustomerReady()) sendCustomerWhatsApp(view, "New");
  } catch (error) { console.error(error); }
  try { sendLowStockAlert(lowAlerts); } catch (error) { console.error(error); }
}

function metaCustomerReady() {
  return !!(getSecret("META_WA_TOKEN") && getSecret("META_WA_PHONE_ID") && getSecret("META_WA_TEMPLATE_CUSTOMER"));
}

function sendCustomerWhatsApp(view, status) {
  const to = view.whatsapp || view.phone;
  const link = whatsappLinkFor(view, status);
  const first = (view.name || "").split(" ")[0] || "there";
  const res = sendMetaTemplate(to, getSecret("META_WA_TEMPLATE_CUSTOMER"), [first, view.orderId, link.text], "customer.whatsapp", view.orderId);
  return res.ok;
}

function notifyStatusChange(view, from) {
  const settings = getSettings();
  const out = { email: false, whatsapp: false };
  if (listOf(settings.customerNotifyStatuses).indexOf(view.status) === -1) return out;
  try { out.email = sendCustomerOrderEmail(view, "status"); } catch (error) { console.error(error); }
  try {
    if (settings.customerWhatsappMode === "auto" && metaCustomerReady()) out.whatsapp = sendCustomerWhatsApp(view, view.status);
  } catch (error) { console.error(error); }
  return out;
}

/* admin presses "resend" on an order */
function orderNotify(body) {
  requirePerm("orders.notify");
  const row = findOrderRow(body.orderId);
  if (!row) fail("Order not found.", "not_found");
  const view = orderView(row);
  const what = str(body.what);
  if (what === "customerEmail") {
    if (!view.email) fail("This customer did not give an email address.");
    const ok = sendCustomerOrderEmail(view, body.kind === "confirmation" ? "confirmation" : "status", clip(body.message, 400));
    if (!ok) fail("The email could not be sent. See Settings > Notifications > log.");
    return { success: true };
  }
  if (what === "adminAlert") {
    notifyNewOrder(view);
    return { success: true };
  }
  if (what === "customerWhatsApp") {
    if (!metaCustomerReady()) fail("Automatic WhatsApp needs the Meta Cloud API. Use the WhatsApp button instead.");
    if (!sendCustomerWhatsApp(view, view.status)) fail("WhatsApp message failed. See the notification log.");
    return { success: true };
  }
  fail("Unknown notification type.");
}

function notificationsTest(body) {
  requirePerm("notifications.test");
  const settings = getSettings();
  const target = str(body.target);
  const stamp = nowStr();
  if (target === "email") {
    if (!settings.notifyEmailTo) fail("Add an email address first.");
    const res = sendEmail({
      to: settings.notifyEmailTo.split(",")[0].trim(),
      subject: "[" + settings.storeName + "] Test email",
      text: "This is a test email from your store admin panel. Sent at " + stamp + ".",
      event: "admin.test"
    });
    return { success: res.ok, error: res.ok ? "" : (res.error === "quota" ? "Daily email limit reached." : res.error), message: res.ok ? "Test email sent to " + settings.notifyEmailTo : "" };
  }
  if (target === "channel") {
    if (settings.notifyChannel === "none") fail("Choose a WhatsApp / Telegram option first.");
    const res = sendAdminChannel("Test message from " + settings.storeName + " admin (" + stamp + ")", "admin.test", "");
    return { success: res.ok, error: res.ok ? "" : res.error, message: res.ok ? "Test message sent." : "" };
  }
  if (target === "customerWhatsApp") {
    if (!metaCustomerReady()) fail("The Meta WhatsApp Cloud API is not set up yet.");
    const phone = normalizePhone(body.phone || settings.notifyPhone);
    const res = sendMetaTemplate(phone, getSecret("META_WA_TEMPLATE_CUSTOMER"), ["Test", "PS-TEST", "This is a test update"], "customer.test", "");
    return { success: res.ok, error: res.ok ? "" : res.error, message: res.ok ? "Template message sent to " + phone : "" };
  }
  fail("Unknown test target.");
}

function notificationLogList(body) {
  requirePerm("notifications.test");
  const rows = T.notifyLog.readAll(true).slice(-Math.min(num(body && body.limit, 80), 300)).reverse();
  return { success: true, items: rows.map(function (r) { return pickKeys(r, ["time", "channel", "to", "event", "ref", "status", "detail"]); }) };
}

/* ---------------------------------------------------------
   GOOGLE FORM ORDERS (old checkout, or the public Form)
--------------------------------------------------------- */
function onFormSubmitTrigger(e) {
  resetRequestState();
  try {
    const assigned = assignMissingOrderIds();
    try { syncCustomers(); } catch (error) { console.error("customer sync failed: " + error); }
    assigned.forEach(function (id) {
      const row = findOrderRow(id);
      if (!row) return;
      const view = orderView(row);
      afterOrderPlaced(view, []);
    });
  } catch (error) {
    console.error("onFormSubmit failed: " + error);
  }
}
/* =========================================================
   RETURNS / REFUNDS
========================================================= */
const RETURN_STATUSES = ["requested", "approved", "received", "refunded", "rejected"];

function returnView(r) {
  return {
    id: r.id, orderId: r.orderId, created: r.created, type: r.type, items: listOf(r.items),
    amount: r.amount, reason: r.reason, status: r.status, restock: r.restock,
    restocked: r.restocked, note: r.note, updated: r.updated
  };
}

function returnsList() {
  requirePerm("orders.view");
  const names = {};
  T.orders.readAll().forEach(function (o) { names[o.orderId] = { name: o.name, phone: o.phone, total: o.total }; });
  return {
    success: true,
    returns: T.returns.readAll(true).reverse().map(function (r) {
      const v = returnView(r);
      v.customer = names[r.orderId] || null;
      return v;
    })
  };
}

function returnCreate(body) {
  requirePerm("orders.edit");
  const type = ["return", "refund", "exchange"].indexOf(body.type) !== -1 ? body.type : "return";
  const reason = clip(body.reason, 400);
  if (reason.length < 3) fail("Please write the reason.");
  return withLock(function () {
    const order = findOrderRow(body.orderId);
    if (!order) fail("Order not found.", "not_found");
    const view = orderView(order);
    const items = listOf(body.items).map(function (i) {
      return { id: str(i.id), variantId: str(i.variantId), name: clip(i.name, 140), qty: Math.max(1, Math.floor(num(i.qty, 1))) };
    }).filter(function (i) { return i.name; });
    const amount = Math.min(view.total, Math.max(0, taka(body.amount)));
    const record = {
      id: uid("rt_"), orderId: view.orderId, created: nowStr(), type: type, items: items,
      amount: amount, reason: reason, status: "requested", restock: boolOf(body.restock, true),
      restocked: false, note: "", updated: nowStr()
    };
    T.returns.append(record);
    addHistory(view.orderId, "Return requested", "", "", reason, false);
    logActivity("return.create", view.orderId, type + " " + fmtMoney(amount));
    return { success: true, return: returnView(record) };
  });
}

function returnUpdate(body) {
  requirePerm("orders.edit");
  return withLock(function () {
    const r = T.returns.findBy("id", str(body.id));
    if (!r) fail("Return not found.", "not_found");
    const patch = { updated: nowStr() };
    if (body.note !== undefined) patch.note = clip(body.note, 400);
    if (body.amount !== undefined) patch.amount = Math.max(0, taka(body.amount));
    if (body.restock !== undefined && !r.restocked) patch.restock = boolOf(body.restock, true);
    const nextStatus = body.status !== undefined ? str(body.status) : r.status;
    if (RETURN_STATUSES.indexOf(nextStatus) === -1) fail("Unknown return status.");
    patch.status = nextStatus;

    const order = findOrderRow(r.orderId);
    const wantRestock = patch.restock !== undefined ? patch.restock : r.restock;
    if (nextStatus === "received" && wantRestock && !r.restocked && order) {
      listOf(r.items).forEach(function (i) {
        if (!i.id) return;
        try { changeStock(i.id, i.variantId, i.qty, "Return for " + r.orderId, r.orderId); } catch (error) { /* product removed */ }
      });
      bumpVersion("catalog");
      patch.restocked = true;
    }
    if (nextStatus === "refunded" && order) {
      const amount = patch.amount !== undefined ? patch.amount : r.amount;
      if (amount >= order.total && order.total > 0) T.orders.update(order._row, { paymentStatus: "Refunded", updatedAt: nowStr() });
    }
    T.returns.update(r._row, patch);
    if (nextStatus !== r.status) addHistory(r.orderId, "Return " + nextStatus, r.status, nextStatus, patch.note || "", false);
    logActivity("return.update", r.orderId, nextStatus);
    return { success: true };
  });
}

/* =========================================================
   REPORTS
========================================================= */
function inDay(order, from, to) {
  const d = dayOf(order.timestamp);
  return d >= from && d <= to;
}

function profitOf(view) {
  if (!view.items.length) return null;
  const costKnown = view.items.some(function (i) { return i.cost > 0; });
  if (!costKnown) return null;
  const itemProfit = view.items.reduce(function (s, i) { return s + (i.price - i.cost) * i.qty; }, 0);
  return itemProfit - view.discount;
}

function buildReport(from, to, groupBy, finance) {
  const returnsByOrder = {};
  T.returns.readAll().forEach(function (r) {
    if (r.status === "refunded" || r.status === "received") returnsByOrder[r.orderId] = (returnsByOrder[r.orderId] || 0) + r.amount;
  });

  const totals = {
    orders: 0, booked: 0, delivered: 0, cancelled: 0, returned: 0, revenue: 0, deliveredRevenue: 0,
    discount: 0, deliveryCharges: 0, units: 0, profit: 0, profitOrders: 0, noCostOrders: 0, refunds: 0
  };
  const series = {};
  const products = {};
  const status = {};
  const payment = {};
  const areas = {};
  const coupons = {};
  const customers = {};
  const firstSeen = {};
  const categoriesSales = {};
  const weekdays = [0, 0, 0, 0, 0, 0, 0];
  const productCategory = {};
  T.products.readAll().forEach(function (p) { productCategory[p.id] = str(p.category) || "Uncategorised"; });
  const orderCounts = {};

  const all = T.orders.readAll();
  all.forEach(function (row) {
    if (boolOf(row.trashed, false)) return;
    const key = row.phone || row.email;
    const d = dayOf(row.timestamp);
    if (key && (!firstSeen[key] || d < firstSeen[key])) firstSeen[key] = d;
    if (key && CONFIG.DEAD_STATUSES.indexOf(row.status) === -1) orderCounts[key] = (orderCounts[key] || 0) + 1;
  });

  all.forEach(function (row) {
    if (boolOf(row.trashed, false)) return;
    if (!inDay(row, from, to)) return;
    const view = orderView(row);
    const dead = CONFIG.DEAD_STATUSES.indexOf(view.status) !== -1;
    totals.orders++;
    status[view.status] = (status[view.status] || 0) + 1;
    if (view.status === "Cancelled") totals.cancelled++;
    if (view.status === "Returned") totals.returned++;
    if (dead) return;

    totals.booked++;
    totals.revenue += view.total;
    totals.discount += view.discount;
    totals.deliveryCharges += view.deliveryCharge;
    totals.units += view.quantity;
    if (view.status === "Delivered") { totals.delivered++; totals.deliveredRevenue += view.total; }
    totals.refunds += Math.min(view.total, returnsByOrder[view.orderId] || 0);

    const bucket = groupBy === "month" ? monthOf(dayOf(view.timestamp)) : dayOf(view.timestamp);
    if (!series[bucket]) series[bucket] = { label: bucket, orders: 0, revenue: 0, profit: 0 };
    series[bucket].orders++;
    series[bucket].revenue += view.total;

    const profit = profitOf(view);
    if (profit === null) totals.noCostOrders++;
    else { totals.profit += profit; totals.profitOrders++; series[bucket].profit += profit; }

    payment[view.payment || "Unknown"] = (payment[view.payment || "Unknown"] || 0) + 1;
    const area = view.area || "Unknown";
    areas[area] = areas[area] || { area: area, orders: 0, revenue: 0 };
    areas[area].orders++;
    areas[area].revenue += view.total;
    if (view.coupon) {
      coupons[view.coupon] = coupons[view.coupon] || { code: view.coupon, orders: 0, discount: 0 };
      coupons[view.coupon].orders++;
      coupons[view.coupon].discount += view.discount;
    }
    const dayDate = parseDay(dayOf(view.timestamp));
    if (dayDate) weekdays[dayDate.getUTCDay()]++;
    view.items.forEach(function (i) {
      const cat = productCategory[i.id] || "Other";
      categoriesSales[cat] = categoriesSales[cat] || { category: cat, qty: 0, revenue: 0 };
      categoriesSales[cat].qty += i.qty;
      categoriesSales[cat].revenue += i.price * i.qty;
    });
    view.items.forEach(function (i) {
      const pk = i.id || i.name;
      const p = products[pk] = products[pk] || { id: i.id, name: i.name, qty: 0, revenue: 0, profit: 0, hasCost: false };
      p.qty += i.qty;
      p.revenue += i.price * i.qty;
      if (i.cost > 0) { p.profit += (i.price - i.cost) * i.qty; p.hasCost = true; }
    });
    const ck = view.phone || view.email;
    if (ck && !customers[ck]) customers[ck] = firstSeen[ck] >= from ? "new" : "returning";
  });

  const customerSplit = { new: 0, returning: 0 };
  Object.keys(customers).forEach(function (k) { customerSplit[customers[k]]++; });
  /* repeat rate: of the people who ordered in this period, how many have ordered 2+ times in all */
  const buyers = Object.keys(customers);
  const repeatBuyers = buyers.filter(function (k) { return (orderCounts[k] || 0) >= 2; }).length;

  const labels = Object.keys(series).sort();
  /* fill empty days so the chart has no gaps */
  let seriesList = labels.map(function (l) { return series[l]; });
  if (groupBy !== "month") {
    seriesList = [];
    let d = from;
    let guard = 0;
    while (d <= to && guard++ < 400) {
      seriesList.push(series[d] || { label: d, orders: 0, revenue: 0, profit: 0 });
      d = addDays(d, 1);
    }
  }

  const productList = Object.keys(products).map(function (k) { return products[k]; });
  const best = productList.slice().sort(function (a, b) { return b.qty - a.qty; }).slice(0, 15);
  const bestByRevenue = productList.slice().sort(function (a, b) { return b.revenue - a.revenue; }).slice(0, 10)
    .map(function (b) { return { id: b.id, name: b.name, qty: b.qty, revenue: b.revenue }; });

  if (!finance) {
    totals.profit = null;
    seriesList.forEach(function (s) { s.profit = null; });
    best.forEach(function (b) { b.profit = null; });
  }

  return {
    from: from, to: to, groupBy: groupBy,
    totals: totals,
    averageOrder: totals.booked ? Math.round(totals.revenue / totals.booked) : 0,
    series: seriesList,
    best: best,
    status: status,
    payment: payment,
    areas: Object.keys(areas).map(function (k) { return areas[k]; }).sort(function (a, b) { return b.orders - a.orders; }).slice(0, 15),
    areasByRevenue: Object.keys(areas).map(function (k) { return areas[k]; }).sort(function (a, b) { return b.revenue - a.revenue; }).slice(0, 15),
    coupons: Object.keys(coupons).map(function (k) { return coupons[k]; }),
    customers: customerSplit,
    repeat: { buyers: buyers.length, repeatBuyers: repeatBuyers, rate: buyers.length ? Math.round(repeatBuyers * 1000 / buyers.length) / 10 : 0 },
    cancelRate: totals.orders ? Math.round((totals.cancelled + totals.returned) * 1000 / totals.orders) / 10 : 0,
    itemsPerOrder: totals.booked ? Math.round(totals.units * 10 / totals.booked) / 10 : 0,
    categories: Object.keys(categoriesSales).map(function (k) { return categoriesSales[k]; }).sort(function (a, b) { return b.revenue - a.revenue; }).slice(0, 12),
    weekdays: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map(function (label, i) { return { label: label, orders: weekdays[i] }; }),
    bestByRevenue: bestByRevenue
  };
}

function reportData(body) {
  requirePerm("reports.view");
  let to = clip(body.to, 10) || todayStr();
  let from = clip(body.from, 10) || addDays(to, -29);
  if (!parseDay(from) || !parseDay(to)) fail("Dates must look like 2026-01-31.");
  if (from > to) { const t = from; from = to; to = t; }
  const span = (parseDay(to).getTime() - parseDay(from).getTime()) / 86400000;
  if (span > 800) fail("Please choose a shorter date range (under 2 years).");
  const groupBy = body.groupBy === "month" || span > 120 ? "month" : "day";
  return { success: true, report: buildReport(from, to, groupBy, can("finance.view")) };
}

function dashboardData() {
  requirePerm("orders.view");
  assignMissingOrderIds();
  const finance = can("finance.view");
  const today = todayStr();
  const month = monthOf(today);
  const rows = T.orders.readAll().filter(function (r) { return !boolOf(r.trashed, false); });

  const counts = {};
  let todayOrders = 0;
  let todayRevenue = 0;
  let monthOrders = 0;
  let monthRevenue = 0;
  let pendingPayments = 0;
  rows.forEach(function (r) {
    const st = r.status || CONFIG.DEFAULT_STATUS;
    counts[st] = (counts[st] || 0) + 1;
    const dead = CONFIG.DEAD_STATUSES.indexOf(st) !== -1;
    const d = dayOf(r.timestamp);
    if (d === today) { todayOrders++; if (!dead) todayRevenue += r.total; }
    if (monthOf(d) === month && !dead) { monthOrders++; monthRevenue += r.total; }
    if (r.paymentStatus === "Pending verification" && !dead) pendingPayments++;
  });

  const report = buildReport(addDays(today, -29), today, "day", finance);
  const recent = rows.slice(-8).reverse().map(function (r) {
    const v = orderView(r);
    return { orderId: v.orderId, name: v.name, total: v.total, status: v.status, timestamp: v.timestamp, payment: v.payment };
  });

  return {
    success: true,
    today: { orders: todayOrders, revenue: todayRevenue },
    month: { orders: monthOrders, revenue: monthRevenue, profit: finance ? report.totals.profit : null },
    counts: counts,
    pendingPayments: pendingPayments,
    openReturns: T.returns.filter(function (r) { return r.status === "requested" || r.status === "approved"; }).length,
    parcelsAttention: attentionCount(),
    newMessages: T.messages.filter(function (m) { return m.status === "new"; }).length,
    pendingReviews: T.reviews.filter(function (r) { return r.status === "pending"; }).length,
    stockAlertsWaiting: T.stockAlerts.filter(function (a) { return a.status === "waiting"; }).length,
    abandonedOpen: T.abandonedCarts.filter(function (a) { return a.status === "open" && ageMinutes(a.updated) >= num(getSettings().abandonedMinutes, 60); }).length,
    repeatRate: report.repeat ? report.repeat.rate : 0,
    lowStock: lowStockItems().slice(0, 10),
    recent: recent,
    series: report.series,
    best: report.best.slice(0, 5),
    warnings: {
      defaultPassword: _actor.role === "owner" && ownerUsesDefaultPassword(),
      notifications: !getSettings().notifyEmailEnabled && getSettings().notifyChannel === "none"
    }
  };
}

function ownerUsesDefaultPassword() {
  try {
    const owner = T.admins.findBy("id", "u_owner") || T.admins.readAll()[0];
    if (!owner) return false;
    const key = "ps:defpw:" + sha256Hex(owner.hash).slice(0, 16);
    const hit = cacheGet(key);
    if (hit !== null) return hit === 1;
    const same = checkPasswordHash(CONFIG.KNOWN_DEFAULT_PASSWORD, owner.hash);
    cachePut(key, same ? 1 : 0, 3600);
    return same;
  } catch (error) {
    return false;
  }
}

function activityList(body) {
  requirePerm("activity.view");
  let rows = T.activity.readAll(true);
  const actor = str(body && body.actor);
  if (actor) rows = rows.filter(function (r) { return r.actor === actor; });
  rows = rows.slice(-Math.min(num(body && body.limit, 200), 1000)).reverse();
  return { success: true, items: rows.map(function (r) { return pickKeys(r, ["time", "actor", "role", "action", "target", "details"]); }) };
}
/* =========================================================
   ROUTER  -  doGet / doPost
========================================================= */

function resetRequestState() {
  _actor = null;
  _settingsMemo = null;
  _propsMemo = null;
  _lockDepth = 0;
  _courierCfg = null;
  _notifyCfg = null;
  Object.keys(T).forEach(function (k) { T[k]._rows = null; });
}

function combinedVersion() {
  return ["settings", "catalog", "banners", "content", "reviews"].map(versionOf).join("-");
}

function bootstrapData(clientVersion) {
  const version = combinedVersion();
  if (clientVersion && clientVersion === version) {
    return { success: true, unchanged: true, v: version };
  }
  const catalog = publicCatalog();
  return {
    success: true,
    v: version,
    settings: publicSettings(),
    products: catalog.products,
    categories: catalog.categories,
    banners: bannersPublic(),
    content: contentPublic(),
    reviews: reviewsFeatured()
  };
}

/* ---------------------------------------------------------
   GET  (public only)
--------------------------------------------------------- */
function doGet(e) {
  resetRequestState();
  try {
    const p = (e && e.parameter) || {};
    const action = str(p.action) || "ping";

    if (action === "logo") return logoProxy(p.id);
    if (action === "ping") {
      return jsonResponse({ success: true, message: "PearlSkino BD API is running.", version: API_VERSION, timestamp: new Date().toISOString() });
    }
    if (action === "bootstrap") return jsonResponse(bootstrapData(str(p.v)));
    if (action === "storeSettings") return jsonResponse({ success: true, settings: publicSettings() });
    if (action === "products") {
      const catalog = publicCatalog();
      return jsonResponse({ success: true, products: catalog.products, categories: catalog.categories });
    }
    if (action === "content") return jsonResponse({ success: true, content: contentPublic() });
    if (action === "together") return jsonResponse(togetherPublic());
    if (action === "product") return jsonResponse(productMetaPublic(p.id));
    if (action === "sitemap") return jsonResponse(sitemapPublic());
    if (action === "reviews") return jsonResponse(reviewsPublicFor(p.productId));
    if (action === "landing") return jsonResponse(landingPublic(p.slug));
    return jsonResponse({ success: false, error: "Unknown action." });
  } catch (error) {
    return jsonResponse(errorPayload(error));
  }
}

function errorPayload(error) {
  if (error && error.api) {
    const out = { success: false, error: error.message, code: error.code };
    if (error.code === "auth") out.authenticated = false;
    return out;
  }
  console.error(error && error.stack ? error.stack : String(error));
  return { success: false, error: "Something went wrong. Please try again.", code: "server" };
}

/* ---------------------------------------------------------
   POST
--------------------------------------------------------- */
function parseBody(e) {
  const raw = e && e.postData && e.postData.contents ? e.postData.contents : "";
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        /* webhooks cannot add an "action" to their JSON: it rides on the URL (?action=courierWebhook&key=...) */
        const q = (e && e.parameter) || {};
        if (!parsed.action && q.action) { parsed.action = q.action; parsed.whKey = q.key || ""; }
        return parsed;
      }
    } catch (error) { /* fall through */ }
  }
  return Object.assign({}, (e && e.parameter) || {});
}

const PUBLIC_ROUTES = {
  login: adminLogin,
  placeOrder: placeOrderPublic,
  trackOrder: trackOrderPublic,
  contact: contactPublic,
  validateCoupon: couponValidatePublic,
  customerRegister: customerRegister,
  customerLogin: customerLogin,
  customerMe: customerMe,
  customerUpdate: customerUpdate,
  customerWishlist: customerWishlist,
  customerOrders: customerOrders,
  customerClaimOrder: customerClaimOrder,
  customerForgot: customerForgot,
  customerReset: customerReset,
  submitReview: reviewSubmitPublic,
  cartSave: cartSavePublic,
  stockNotify: stockNotifyPublic,
  courierWebhook: courierWebhook,
  trackFind: trackFindPublic
};

function settingsAdminGet() {
  requirePerm("settings.edit");
  return {
    success: true,
    settings: getSettings(),
    secrets: can("settings.secrets") ? secretStatus() : null,
    channelReady: {
      callmebot: !!getSecret("CALLMEBOT_APIKEY"),
      telegram: !!(getSecret("TELEGRAM_BOT_TOKEN") && getSecret("TELEGRAM_CHAT_ID")),
      meta: !!(getSecret("META_WA_TOKEN") && getSecret("META_WA_PHONE_ID") && getSecret("META_WA_TEMPLATE_ADMIN")),
      metaCustomer: metaCustomerReady()
    },
    triggers: triggerStatus(),
    version: API_VERSION
  };
}

const ADMIN_ROUTES = {
  session: adminSession,
  dashboard: dashboardData,
  report: reportData,

  businessSync: businessSync,
  businessStatus: businessStatus,

  orders: ordersAdminList,
  orderDetail: orderDetail,
  orderStatus: orderUpdateStatus,
  orderEdit: orderUpdateFields,
  orderCreate: orderCreateManual,
  orderTrash: orderTrash,
  orderRestore: orderRestore,
  orderPurge: orderPurge,
  orderNotify: orderNotify,

  returns: returnsList,
  returnCreate: returnCreate,
  returnUpdate: returnUpdate,

  customers: customersAdminList,
  customerDetail: customerDetail,
  customerFlag: customerFlagSave,
  customerCreate: customerCreate,
  customerDelete: customerDelete,
  customerRestore: customerRestore,
  customerBroadcast: customerBroadcast,
  abandoned: abandonedList,
  abandonedUpdate: abandonedUpdate,
  abandonedDelete: abandonedDelete,
  stockAlerts: stockAlertsList,
  stockAlertUpdate: stockAlertUpdate,
  stockAlertDelete: stockAlertDelete,
  accounts: accountsAdminList,
  accountAction: accountAdminAction,

  products: productsAdminList,
  productSave: productSave,
  productVisibility: productSetVisibility,
  productPurge: productDeleteForever,
  productReorder: productReorder,
  productBulk: productBulk,
  productImport: productImport,
  stockAdjust: stockAdjust,
  inventoryLog: inventoryLogList,
  lowStock: function () { requirePerm("inventory.view"); return { success: true, items: lowStockItems() }; },
  categories: categoriesAdminList,
  categoryCreate: categoryCreate,
  categoryUpdate: categoryUpdate,
  categoryReorder: categoryReorder,

  coupons: couponsAdminList,
  couponSave: couponSave,
  couponDelete: couponDelete,
  banners: bannersAdminList,
  bannerSave: bannerSave,
  bannerDelete: bannerDelete,
  bannerReorder: bannerReorder,
  reviews: reviewsAdminList,
  reviewModerate: reviewModerate,
  reviewDelete: reviewDelete,
  messages: messagesAdminList,
  messageUpdate: messageUpdate,
  messageDelete: messageDelete,

  content: contentAdminList,
  contentDraft: contentSaveDraft,
  contentPublish: contentPublish,
  contentDiscard: contentDiscard,
  contentHistory: contentHistoryList,
  contentRevert: contentRevert,

  settings: settingsAdminGet,
  settingsSave: function (body) { return updateSettings(body.settings); },
  secretsSave: saveSecrets,
  notificationsTest: notificationsTest,
  notificationLog: notificationLogList,
  triggersInstall: function () { requirePerm("backups.run"); return installTriggers(); },
  uploadProductImage: uploadProductImage,
  uploadProductVideo: uploadProductVideo,
  uploadLogo: uploadLogo,

  team: teamList,
  teamSave: teamSave,
  teamLogoutAll: teamLogoutAll,
  activity: activityList,
  backups: backupsList,
  backupCreate: backupCreate,
  backupRestore: backupRestore,
  backupFull: backupFull,
  financeData: financeData,
  purchaseSave: purchaseSave,
  purchaseDelete: purchaseDelete,
  purchaseReceive: purchaseReceive,
  expenseSave: expenseSave,
  expenseDelete: expenseDelete,
  investmentSave: investmentSave,
  investmentDelete: investmentDelete,
  priceCalc: priceCalc,
  changePassword: adminChangePassword,

  riskCheck: riskCheckAdmin,
  courierConfig: courierConfigGet,
  courierConfigSave: courierConfigSave,
  courierPlan: courierPlan,
  courierBulkBook: courierBulkBook,
  courierAreas: courierAreasAdmin,
  courierDesk: courierDesk,
  courierDigest: function () { requirePerm("orders.courier"); return Object.assign({ success: true }, courierDigestRun(true)); },
  courierReport: courierReport,
  courierCod: courierCod,
  courierMarkPaid: courierMarkPaid,
  orderMarkNotified: orderMarkNotified,
  bulkCheck: bulkCheck,
  bulkCreate: bulkCreate,
  courierBook: courierBook,
  courierSync: courierSyncAdmin,
  courierHealth: courierHealthAdmin,
  courierTriggerInstall: function () { requirePerm("backups.run"); return installCourierTrigger(); },
  landingPages: landingAdminList,
  landingSave: landingSave,
  landingDelete: landingDelete
};

/* actions that change orders, products or stock: the business tabs must be re-synced */
const BIZ_DIRTY_PUBLIC = ["placeOrder", "customerClaimOrder"];
const BIZ_DIRTY_ADMIN = /^(order|return|product|stock|inventory|backup|restore|catalog)/i;

function doPost(e) {
  resetRequestState();
  try {
    const body = parseBody(e);
    const action = str(body.action);
    if (!action) fail("Missing action.");

    if (action === "logout") return jsonResponse(adminLogout(body.token));

    if (PUBLIC_ROUTES[action]) {
      const publicResult = PUBLIC_ROUTES[action](body);
      if (BIZ_DIRTY_PUBLIC.indexOf(action) !== -1) markBizDirty();
      return jsonResponse(publicResult);
    }
    const handler = ADMIN_ROUTES[action];
    if (!handler) fail("Unknown action.");
    requireAdmin(body.token);
    const result = handler(body);
    if (result && result.success === undefined) result.success = true;
    if (BIZ_DIRTY_ADMIN.test(action)) markBizDirty();
    return jsonResponse(result);
  } catch (error) {
    return jsonResponse(errorPayload(error));
  }
}

/* =========================================================
   SETUP  -  run once from the editor  (Run > setupPearlSkino)
========================================================= */
function triggerStatus() {
  const out = { formSubmit: false, daily: false, edit: false, tick: false, courier: false };
  try {
    ScriptApp.getProjectTriggers().forEach(function (t) {
      if (t.getHandlerFunction() === "onFormSubmitTrigger") out.formSubmit = true;
      if (t.getHandlerFunction() === "dailyBackup") out.daily = true;
      if (t.getHandlerFunction() === "onSheetEditTrigger") out.edit = true;
      if (t.getHandlerFunction() === "bizTick") out.tick = true;
      if (t.getHandlerFunction() === "courierTick") out.courier = true;
    });
  } catch (error) { /* needs scriptapp scope */ }
  return out;
}

function installTriggers() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const existing = ScriptApp.getProjectTriggers();
  ["onFormSubmitTrigger", "dailyBackup"].forEach(function (name) {
    existing.forEach(function (t) {
      if (t.getHandlerFunction() === name) ScriptApp.deleteTrigger(t);
    });
  });
  ScriptApp.newTrigger("onFormSubmitTrigger").forSpreadsheet(ss).onFormSubmit().create();
  ScriptApp.newTrigger("dailyBackup").timeBased().everyDays(1).atHour(3).create();
  return { success: true, triggers: triggerStatus() };
}

function setupPearlSkino() {
  resetRequestState();
  return withLock(function () {
    const report = [];
    T.orders.open();
    report.push("Orders sheet ready");
    let opened = 0;
    Object.keys(T).forEach(function (k) {
      if (k === "orders") return;
      if (T[k].opts.optional && !T[k].exists()) return; /* business tabs come from the workbook */
      T[k].open();
      opened++;
    });
    report.push("Created / repaired " + opened + " other sheets");

    const addedSettings = initializeSettingsSheet();
    report.push("Settings: " + addedSettings + " new setting rows");

    ensureOwner();
    report.push("Owner login ready (username: owner)");

    try {
      const added = syncCustomers();
      report.push("Customers: " + added + " added from orders / accounts (" + T.customers.readAll(true).length + " total)");
    } catch (error) {
      report.push("Customers NOT synced: " + error.message);
    }

    ensureCategoriesForProducts();
    report.push("Categories: " + T.categories.readAll(true).length);

    try {
      installTriggers();
      report.push("Triggers installed (new Google Form orders + daily backup)");
    } catch (error) {
      report.push("Triggers NOT installed: " + error.message + " - run installTriggers manually");
    }
    try {
      installBusinessTriggers();
      report.push("Sheet-edit + 5-minute sync triggers installed (sheet changes reach the shop at once)");
    } catch (error) {
      report.push("Sheet-edit triggers NOT installed: " + error.message + " - run installBusinessTriggers manually");
    }
    try {
      if (bizReady()) {
        const sync = bizSyncAll("setup");
        report.push("Business tabs found - Sales Log synced: " + JSON.stringify(sync.sales));
      } else {
        report.push("Business Manager tabs not found (Sales Log etc.) - finance sync is off until you add them");
      }
    } catch (error) {
      report.push("Business sync NOT run: " + error.message);
    }

    report.push("Courier: Steadfast booking/sync is ready; the hourly status check is installed from Settings > Notifications & keys after you save the Steadfast keys");
    secretKey();
    bumpVersion("settings", "catalog", "banners", "content", "reviews", "admins");
    const text = "PearlSkino API v" + API_VERSION + " setup complete:\n- " + report.join("\n- ");
    console.log(text);
    return text;
  });
}


/* =========================================================
   COURIERS v2  -  Steadfast, Pathao, RedX, eCourier (+ Paperfly / Carrybee slots).

   * Every courier is one small adapter below; the rest of the shop only talks to the
     normalised functions (courierBookOne, courierStatusOf, fraudLookup...).
   * Keys live in Script Properties (saved from Admin > Settings > Couriers), never in the website.
   * A courier failing never blocks an order: booking is something the owner presses.
   * Unverified guesses are marked  UNVERIFIED  - they need one real test order.
========================================================= */
const COURIER_IDS = ["steadfast", "pathao", "redx", "ecourier", "paperfly", "carrybee"];
const COURIER_FINAL = ["delivered", "partial_delivered", "returned", "cancelled"];
const COURIER_PER_RUN = 40;
const COURIER_LOG_KEEP = 200;
const BULK_LOG_KEEP = 3000;
const RISK_CACHE_DAYS = 14;

/* the normalised statuses every courier is mapped onto */
const COURIER_TEXT = {
  booked: "Booked - waiting for pickup", picked: "Picked up", transit: "In transit", out: "Out for delivery",
  hold: "On hold", delivered: "Delivered", partial_delivered: "Partly delivered", returning: "Returning to you",
  returned: "Returned to you", cancelled: "Cancelled by courier", exceptional: "Problem - lost or damaged"
};

const COURIER_DEF = {
  steadfast: {
    name: "Steadfast", supported: true, fraud: true, webhook: true,
    live: "https://portal.packzy.com/api/v1", sandbox: "",
    secrets: [
      ["STEADFAST_API_KEY", "API key", "Steadfast merchant panel > API settings"],
      ["STEADFAST_SECRET_KEY", "Secret key", "Same page as the API key"],
      ["STEADFAST_WEBHOOK_KEY", "Webhook key (optional)", "Any long random text, only for live pushes"]
    ],
    fields: []
  },
  pathao: {
    name: "Pathao", supported: true, fraud: true,
    live: "https://api-hermes.pathao.com", sandbox: "https://courier-api-sandbox.pathao.com",
    secrets: [
      ["PATHAO_CLIENT_ID", "Client ID", "Merchant panel > Developer API"],
      ["PATHAO_CLIENT_SECRET", "Client secret", "Same page"],
      ["PATHAO_EMAIL", "Merchant email", "The email you log in to Pathao with"],
      ["PATHAO_PASSWORD", "Merchant password", "Stored privately in Google Script Properties only"]
    ],
    fields: [
      { k: "storeId", label: "Store ID", help: "Pathao panel > Stores > copy the Store Id", type: "text", required: true },
      { k: "deliveryType", label: "Delivery type", help: "48 = normal, 12 = on-demand", type: "select", options: ["48", "12"], def: "48" }
    ]
  },
  redx: {
    name: "RedX", supported: true, fraud: false,
    live: "https://openapi.redx.com.bd/v1.0.0-beta", sandbox: "https://sandbox.redx.com.bd/v1.0.0-alpha",
    secrets: [["REDX_API_TOKEN", "API access token", "RedX developer API page"]],
    fields: [{ k: "pickupStoreId", label: "Pickup store ID", help: "RedX panel > Pickup stores", type: "text", required: true }]
  },
  ecourier: {
    name: "eCourier", supported: true, fraud: true,
    live: "https://backoffice.ecourier.com.bd/api", sandbox: "https://staging.ecourier.com.bd/api",
    secrets: [
      ["ECOURIER_API_KEY", "API key", ""],
      ["ECOURIER_API_SECRET", "API secret", ""],
      ["ECOURIER_USER_ID", "User ID", "Your eCourier login ID"]
    ],
    fields: [{ k: "packageCode", label: "Package code", help: "From eCourier's package list (ask them, or use the test button)", type: "text", required: true }]
  },
  paperfly: {
    name: "Paperfly", supported: false, fraud: false, live: "", sandbox: "",
    secrets: [
      ["PAPERFLY_USERNAME", "Username", ""], ["PAPERFLY_PASSWORD", "Password", ""], ["PAPERFLY_KEY", "API key", ""]
    ],
    fields: [], note: "Paperfly does not publish its API. Send their API document (from your merchant panel) and this card will be switched on."
  },
  carrybee: {
    name: "Carrybee", supported: false, fraud: false, live: "", sandbox: "",
    secrets: [["CARRYBEE_CLIENT_ID", "Client ID", ""], ["CARRYBEE_CLIENT_SECRET", "Client secret", ""]],
    fields: [], note: "Carrybee's API document is needed before this can be switched on."
  }
};

function blankNum(v) {
  if (v === "" || v === undefined || v === null) return null;
  const n = Number(v);
  return isNaN(n) ? null : n;
}

/* ids from the courier lists are saved as text in the sheet; the couriers want numbers */
function idVal(x) {
  return /^\d+$/.test(String(x)) ? Number(x) : x;
}

function courierNameOf(id) {
  const k = str(id).toLowerCase();
  return COURIER_DEF[k] ? COURIER_DEF[k].name : str(id);
}

function courierStatusTextOf(row) {
  const s = row.courierStatus;
  if (!s) return "";
  return COURIER_TEXT[s] || str(s);
}

/* ---------- configuration (non-secret, kept in one Script Property) ---------- */
let _courierCfg = null;

function courierCfg() {
  if (_courierCfg) return _courierCfg;
  let saved = {};
  try { saved = JSON.parse(getProp("COURIER_CFG", "{}")) || {}; } catch (error) { saved = {}; }
  const cfg = {
    rule: ["auto"].concat(COURIER_IDS).indexOf(saved.rule) !== -1 ? saved.rule : "auto",
    priority: Array.isArray(saved.priority) && saved.priority.length ? saved.priority.filter(function (c) { return COURIER_IDS.indexOf(c) !== -1; }) : ["pathao", "steadfast", "redx", "ecourier"],
    fraudAtOrder: saved.fraudAtOrder !== false,
    fraudCouriers: Array.isArray(saved.fraudCouriers) ? saved.fraudCouriers : [],
    notifyEvents: Array.isArray(saved.notifyEvents) ? saved.notifyEvents : ["picked", "out", "hold", "returning"],
    digest: saved.digest !== false,
    digestDays: Math.max(1, Math.min(14, num(saved.digestDays, 3))),
    returnFlagAt: Math.max(1, Math.min(10, num(saved.returnFlagAt, 2))),
    couriers: {}
  };
  COURIER_IDS.forEach(function (id) {
    const c = (saved.couriers && saved.couriers[id]) || {};
    cfg.couriers[id] = {
      enabled: c.enabled !== false,
      sandbox: !!c.sandbox,
      baseUrl: str(c.baseUrl),
      storeId: str(c.storeId),
      deliveryType: str(c.deliveryType) || "48",
      pickupStoreId: str(c.pickupStoreId),
      packageCode: str(c.packageCode)
    };
  });
  _courierCfg = cfg;
  return cfg;
}

function crBase(id) {
  const c = courierCfg().couriers[id];
  const def = COURIER_DEF[id];
  return (c.baseUrl || (c.sandbox && def.sandbox ? def.sandbox : def.live)).replace(/\/+$/, "");
}

function crSecretsSet(id) {
  return COURIER_DEF[id].secrets.every(function (s) { return s[2] !== undefined && (s[0] === "STEADFAST_WEBHOOK_KEY" || !!getSecret(s[0])); });
}

function crReady(id) {
  const d = COURIER_DEF[id];
  if (!d || !d.supported) return false;
  const c = courierCfg().couriers[id];
  if (!crSecretsSet(id)) return false;
  if (id === "pathao" && !c.storeId) return false;
  if (id === "redx" && !c.pickupStoreId) return false;
  if (id === "ecourier" && !c.packageCode) return false;
  return true;
}

/* couriers that are ready AND switched on */
function crActive() {
  return COURIER_IDS.filter(function (id) { return crReady(id) && courierCfg().couriers[id].enabled; });
}

function steadfastReady() { return crReady("steadfast"); }

function courierConfigGet() {
  requirePerm("orders.courier");
  const cfg = courierCfg();
  const health = courierHealthAll();
  return {
    success: true,
    cfg: { rule: cfg.rule, priority: cfg.priority, fraudAtOrder: cfg.fraudAtOrder, fraudCouriers: cfg.fraudCouriers, notifyEvents: cfg.notifyEvents, digest: cfg.digest, digestDays: cfg.digestDays, returnFlagAt: cfg.returnFlagAt },
    couriers: COURIER_IDS.map(function (id) {
      const d = COURIER_DEF[id];
      const c = cfg.couriers[id];
      return {
        id: id, name: d.name, supported: d.supported, note: d.note || "", fraud: !!d.fraud, webhook: !!d.webhook,
        ready: crReady(id), enabled: c.enabled, sandbox: c.sandbox, baseUrl: c.baseUrl, defaultUrl: d.live, sandboxUrl: d.sandbox,
        secrets: d.secrets.map(function (s) { return { key: s[0], label: s[1], help: s[2], set: !!getSecret(s[0]) }; }),
        fields: d.fields.map(function (f) { return Object.assign({}, f, { value: c[f.k] === "" || c[f.k] === undefined ? (f.def || "") : c[f.k] }); }),
        health: health[id] || {}
      };
    }),
    trigger: courierTriggerStatus(),
    statusText: COURIER_TEXT
  };
}

function courierConfigSave(body) {
  requirePerm("settings.secrets");
  const cur = courierCfg();
  const inCfg = body.cfg || {};
  const next = JSON.parse(JSON.stringify(cur));
  if (inCfg.rule !== undefined && ["auto"].concat(COURIER_IDS).indexOf(inCfg.rule) !== -1) next.rule = inCfg.rule;
  if (Array.isArray(inCfg.priority)) next.priority = inCfg.priority.filter(function (c) { return COURIER_IDS.indexOf(c) !== -1; });
  if (inCfg.fraudAtOrder !== undefined) next.fraudAtOrder = !!inCfg.fraudAtOrder;
  if (Array.isArray(inCfg.fraudCouriers)) next.fraudCouriers = inCfg.fraudCouriers.filter(function (c) { return COURIER_IDS.indexOf(c) !== -1; });
  if (Array.isArray(inCfg.notifyEvents)) next.notifyEvents = inCfg.notifyEvents.filter(function (e) { return COURIER_TEXT[e]; });
  if (inCfg.digest !== undefined) next.digest = !!inCfg.digest;
  if (inCfg.digestDays !== undefined) next.digestDays = Math.max(1, Math.min(14, num(inCfg.digestDays, 3)));
  if (inCfg.returnFlagAt !== undefined) next.returnFlagAt = Math.max(1, Math.min(10, num(inCfg.returnFlagAt, 2)));
  const inC = body.couriers || {};
  COURIER_IDS.forEach(function (id) {
    const c = inC[id];
    if (!c) return;
    const t = next.couriers[id];
    if (c.enabled !== undefined) t.enabled = !!c.enabled;
    if (c.sandbox !== undefined) t.sandbox = !!c.sandbox;
    if (c.baseUrl !== undefined) {
      const u = str(c.baseUrl);
      if (u && !/^https:\/\/[a-z0-9.\-]+(:\d+)?(\/[^\s]*)?$/i.test(u)) fail("The " + COURIER_DEF[id].name + " address must start with https://");
      t.baseUrl = u;
    }
    ["storeId", "deliveryType", "pickupStoreId", "packageCode"].forEach(function (k) {
      if (c[k] !== undefined) t[k] = clip(c[k], 60);
    });
  });
  setProp("COURIER_CFG", JSON.stringify(next));
  _courierCfg = null;
  /* a changed address makes any saved login token useless */
  if (inC.pathao && (inC.pathao.baseUrl !== undefined || inC.pathao.sandbox !== undefined)) cacheDelete("pathao_token");
  logActivity("courier.config", "", "");
  return courierConfigGet();
}

/* ---------- health (small, per courier, in Script Properties: nothing grows) ---------- */
function courierHealthAll() {
  try { return JSON.parse(getProp("COURIER_HEALTH", "{}")) || {}; } catch (error) { return {}; }
}

function courierHealthSet(id, patch) {
  const all = courierHealthAll();
  all[id] = Object.assign(all[id] || {}, patch);
  setProp("COURIER_HEALTH", JSON.stringify(all));
  return all[id];
}

function courierLogAdd(courier, orderId, event, detail) {
  try {
    T.courierLog.append({ time: nowStr(), courier: courierNameOf(courier), orderId: orderId || "", event: event, detail: clip(detail, 400) });
    if (T.courierLog.open().getLastRow() > COURIER_LOG_KEEP + 60) T.courierLog.trimTo(COURIER_LOG_KEEP);
  } catch (error) { /* logging must never break an order */ }
}

function courierHealthNote(id, res, what) {
  if (res.notConfigured) return;
  if (res.ok) { courierHealthSet(id, { lastOk: nowStr(), fails: 0 }); return; }
  const outage = res.network || res.code === 401 || res.code === 403 || res.code === 429 || res.code >= 500;
  if (!outage) return;
  const h = courierHealthSet(id, { lastError: clip(what + ": " + res.error, 200), lastErrorAt: nowStr(), fails: ((courierHealthAll()[id] || {}).fails || 0) + 1 });
  if (h.fails >= 3 && h.alertDay !== todayStr()) {
    courierHealthSet(id, { alertDay: todayStr() });
    try {
      sendEmail({
        to: getSettings().notifyEmailTo, event: "courier-alert", ref: id,
        subject: "Courier problem: " + courierNameOf(id) + " has failed " + h.fails + " times in a row",
        text: "Last error: " + h.lastError + "\nTime: " + h.lastErrorAt + "\n\nOrders are not affected. Check Admin > Settings > Couriers (test button). If the courier changed its API, send me their new document."
      });
    } catch (error) { /* best effort */ }
  }
}

/* ---------- one HTTP wrapper for every courier ---------- */
function flattenErrors(e) {
  if (!e) return "";
  if (typeof e === "string") return e;
  if (Array.isArray(e)) return e.map(flattenErrors).filter(Boolean).join("; ");
  return Object.keys(e).map(function (k) { return flattenErrors(e[k]); }).filter(Boolean).join("; ");
}

function crParse(res) {
  const code = res.getResponseCode();
  const text = res.getContentText();
  let data = null;
  try { data = JSON.parse(text); } catch (error) { /* not JSON */ }
  let apiStatus = code;
  if (data && typeof data === "object") {
    if (typeof data.status === "number") apiStatus = data.status;
    else if (typeof data.code === "number") apiStatus = data.code;
  }
  const ok = code >= 200 && code < 300 && data !== null && apiStatus < 400;
  let error = "";
  if (!ok) {
    error = (data && (flattenErrors(data.errors) || str(data.message) || str(data.error) || str(data.msg))) || ("The courier answered " + code);
  }
  return { ok: ok, code: code, apiStatus: apiStatus, data: data, error: error, raw: clip(text, 300) };
}

function crHttp(method, url, headers, payload) {
  const opts = { method: method.toLowerCase(), muteHttpExceptions: true, followRedirects: false, headers: headers || {} };
  if (payload !== undefined && payload !== null) { opts.contentType = "application/json"; opts.payload = JSON.stringify(payload); }
  let res;
  try {
    res = UrlFetchApp.fetch(url, opts);
  } catch (error) {
    return { ok: false, code: 0, network: true, error: "Could not reach the courier: " + (error && error.message ? error.message : error) };
  }
  return crParse(res);
}

/* ---------- districts: the address says "Dhanmondi, Dhaka" -> Dhaka ---------- */
const BD_DISTRICTS = [
  ["Dhaka", "ঢাকা"], ["Gazipur", "গাজীপুর"], ["Narayanganj", "নারায়ণগঞ্জ"], ["Narsingdi", "নরসিংদী"], ["Manikganj", "মানিকগঞ্জ"],
  ["Munshiganj", "মুন্সিগঞ্জ"], ["Tangail", "টাঙ্গাইল"], ["Kishoreganj", "কিশোরগঞ্জ"], ["Faridpur", "ফরিদপুর"], ["Gopalganj", "গোপালগঞ্জ"],
  ["Madaripur", "মাদারীপুর"], ["Rajbari", "রাজবাড়ী"], ["Shariatpur", "শরীয়তপুর"], ["Chattogram", "চট্টগ্রাম", "chittagong", "ctg"],
  ["Cox's Bazar", "কক্সবাজার", "coxs bazar", "cox bazar", "coxsbazar"], ["Cumilla", "কুমিল্লা", "comilla"], ["Brahmanbaria", "ব্রাহ্মণবাড়িয়া", "brahmanbaria", "b baria"],
  ["Chandpur", "চাঁদপুর"], ["Lakshmipur", "লক্ষ্মীপুর", "laxmipur"], ["Noakhali", "নোয়াখালী"], ["Feni", "ফেনী"], ["Khagrachhari", "খাগড়াছড়ি", "khagrachari"],
  ["Rangamati", "রাঙ্গামাটি"], ["Bandarban", "বান্দরবান"], ["Sylhet", "সিলেট"], ["Moulvibazar", "মৌলভীবাজার", "maulvibazar"], ["Habiganj", "হবিগঞ্জ"],
  ["Sunamganj", "সুনামগঞ্জ"], ["Rajshahi", "রাজশাহী"], ["Bogura", "বগুড়া", "bogra"], ["Joypurhat", "জয়পুরহাট"], ["Naogaon", "নওগাঁ"],
  ["Natore", "নাটোর"], ["Chapainawabganj", "চাঁপাইনবাবগঞ্জ", "nawabganj"], ["Pabna", "পাবনা"], ["Sirajganj", "সিরাজগঞ্জ"], ["Khulna", "খুলনা"],
  ["Bagerhat", "বাগেরহাট"], ["Chuadanga", "চুয়াডাঙ্গা"], ["Jashore", "যশোর", "jessore"], ["Jhenaidah", "ঝিনাইদহ", "jhenidah"], ["Kushtia", "কুষ্টিয়া"],
  ["Magura", "মাগুরা"], ["Meherpur", "মেহেরপুর"], ["Narail", "নড়াইল"], ["Satkhira", "সাতক্ষীরা"], ["Barishal", "বরিশাল", "barisal"],
  ["Barguna", "বরগুনা"], ["Bhola", "ভোলা"], ["Jhalokati", "ঝালকাঠি", "jhalakathi"], ["Patuakhali", "পটুয়াখালী"], ["Pirojpur", "পিরোজপুর"],
  ["Rangpur", "রংপুর"], ["Dinajpur", "দিনাজপুর"], ["Gaibandha", "গাইবান্ধা"], ["Kurigram", "কুড়িগ্রাম"], ["Lalmonirhat", "লালমনিরহাট"],
  ["Nilphamari", "নীলফামারী"], ["Panchagarh", "পঞ্চগড়"], ["Thakurgaon", "ঠাকুরগাঁও"], ["Mymensingh", "ময়মনসিংহ"], ["Jamalpur", "জামালপুর"],
  ["Netrokona", "নেত্রকোণা"], ["Sherpur", "শেরপুর"]
];

/* well-known areas -> district, for addresses that skip the district name */
const AREA_HINTS = {
  Dhaka: "dhanmondi mirpur uttara gulshan banani mohammadpur motijheel badda rampura khilgaon bashundhara mohakhali tejgaon farmgate shyamoli kafrul pallabi jatrabari demra savar keraniganj lalbagh sutrapur wari gendaria shahbag paltan malibagh mugda sabujbagh hazaribagh kamrangirchar shantinagar kakrail azimpur new market nilkhet kalabagan elephant road agargaon kallyanpur adabor shekhertek bosila jigatola kuril vatara nikunja baridhara uttarkhan dakshinkhan turag mohammadpur lalmatia tikatuli shamibagh dholaipar mugdapara basabo",
  Gazipur: "tongi joydebpur gazipur sadar kaliakair konabari kashimpur board bazar",
  Narayanganj: "siddhirganj fatullah sonargaon bandar rupganj narayanganj chashara",
  Chattogram: "agrabad pahartali halishahar panchlaish khulshi nasirabad kotwali chawkbazar bakalia patenga bayezid muradpur sitakunda hathazari raozan anwara lohagara patiya oxygen gec chandgaon bandartila double mooring cdA",
  Sylhet: "zindabazar ambarkhana subidbazar tilagor shahjalal upashahar bandarbazar",
  Khulna: "sonadanga khalishpur daulatpur boyra khulna sadar",
  Rajshahi: "boalia motihar rajpara shah makhdum",
  Barishal: "kawnia nathullabad rupatali",
  Rangpur: "dhap jahaj company mor",
  Mymensingh: "ganginarpar charpara kewatkhali"
};

function normText(t) {
  return " " + String(t || "").toLowerCase().replace(/[.,;:()\-_\/\\#'"]+/g, " ").replace(/\s+/g, " ").trim() + " ";
}

function detectDistrict(address, area) {
  const text = normText(str(address) + " " + str(area));
  let best = "";
  let bestPos = -1;
  BD_DISTRICTS.forEach(function (d) {
    for (let i = 0; i < d.length; i++) {
      const name = normText(d[i]);
      const pos = text.lastIndexOf(name);
      if (pos !== -1 && pos >= bestPos) { best = d[0]; bestPos = pos + name.length; }
    }
  });
  if (best) return best;
  Object.keys(AREA_HINTS).forEach(function (district) {
    AREA_HINTS[district].split(" ").forEach(function (a) {
      if (a && text.indexOf(" " + a + " ") !== -1 && !best) best = district;
    });
  });
  return best;
}

/* two spellings of the same district ("Chattogram" / "Chittagong") */
function sameDistrict(a, b) {
  const x = normText(a);
  const y = normText(b);
  if (x === y) return true;
  for (let i = 0; i < BD_DISTRICTS.length; i++) {
    const names = BD_DISTRICTS[i].map(normText);
    if (names.indexOf(x) !== -1 && names.indexOf(y) !== -1) return true;
  }
  return false;
}

/* longest candidate name found inside the address (candidates: [{id,name,...}]) */
function matchByName(text, list) {
  const hay = normText(text);
  let best = null;
  let bestLen = 0;
  list.forEach(function (c) {
    const n = normText(c.name).trim();
    if (n.length < 3) return;
    if (hay.indexOf(" " + n + " ") !== -1 && n.length > bestLen) { best = c; bestLen = n.length; }
  });
  return best;
}

/* ---------- area lists, fetched once per courier+parent and kept in the "Courier Areas" tab ---------- */
function areasCached(courier, kind, parentId) {
  return T.courierAreas.filter(function (r) { return r.courier === courier && r.kind === kind && String(r.parentId) === String(parentId); });
}

function areasStore(courier, kind, parentId, parentName, list) {
  if (!list.length) return [];
  const rows = list.map(function (x) { return { courier: courier, kind: kind, id: String(x.id), name: String(x.name), parentId: String(parentId), parentName: String(parentName || "") }; });
  T.courierAreas.appendMany(rows);
  return rows;
}

/* =========================================================
   STATUS NORMALISING  (courier's own words -> our 11 keys)
========================================================= */
function normStatus(courier, raw) {
  const s = String(raw || "").toLowerCase().replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim();
  if (!s) return "";
  const has = function () { for (let i = 0; i < arguments.length; i++) if (s.indexOf(arguments[i]) !== -1) return true; return false; };
  if (has("partial")) return "partial_delivered";
  if (has("exceptional", "lost", "damage")) return "exceptional";
  if (has("returning", "return in", "agent returning", "return to") || s === "return" || s === "paid return") return "returning";
  if (has("returned", "return received")) return "returned";
  if (has("cancel")) return courier === "steadfast" ? "cancelled" : "cancelled";
  if (has("delivery failed", "pickup failed", "failed", "hold", "undelivered", "unable")) return "hold";
  if (has("delivered") && !has("not delivered", "approval")) return "delivered";
  if (has("delivered approval")) return "delivered";
  if (has("out for delivery", "assigned for delivery", "on the way to delivery", "delivery in progress", "delivery man", "out delivery")) return "out";
  if (has("picked", "pickup done")) return "picked";
  if (has("transit", "sorting", "hub", "branch", "dispatch", "ready for delivery", "received at", "exchange")) return "transit";
  if (has("pending", "in review", "initiated", "requested", "assigned for pickup", "pickup pending", "pickup in progress", "created", "booked", "unknown")) return "booked";
  return "";
}

/* ---------- small helpers every adapter shares ---------- */
function crAddress(view) {
  const a = squash(view.address);
  const area = squash(view.area);
  return clip(area && a.toLowerCase().indexOf(area.toLowerCase()) === -1 ? a + ", " + area : a, 250);
}

function crCod(view, override) {
  if (override !== undefined && override !== null && override !== "") return Math.max(0, Math.round(num(override, 0)));
  if (view.codOverride !== null && view.codOverride !== undefined && view.codOverride !== "") return Math.max(0, Math.round(num(view.codOverride, 0)));
  return view.paymentStatus === "Paid" ? 0 : Math.round(view.total);
}

function crInstruction(view, extra) {
  const parts = [];
  if (str(extra)) parts.push(str(extra));
  else if (view.courierNote) parts.push(view.courierNote);
  if (view.note) parts.push("Customer: " + view.note);
  return clip(parts.join(" | "), 200);
}

function crPick(obj, keys) {
  for (let i = 0; i < keys.length; i++) {
    const v = obj && obj[keys[i]];
    if (v !== undefined && v !== null && v !== "") return v;
  }
  return "";
}

/* =========================================================
   STEADFAST
   Base address is editable in Settings (some docs show portal.packzy.com, some api.steadfast.io).
========================================================= */
function sfCall(method, path, payload) {
  const key = getSecret("STEADFAST_API_KEY");
  const secret = getSecret("STEADFAST_SECRET_KEY");
  if (!key || !secret) return { ok: false, code: 0, error: "Steadfast keys are not saved yet.", notConfigured: true };
  const res = crHttp(method, crBase("steadfast") + path, { "Api-Key": key, "Secret-Key": secret, "Accept": "application/json" }, payload);
  res.error = res.error && !res.network ? res.error.replace(/^The courier/, "Steadfast") : res.error;
  return res;
}

const CR_STEADFAST = {
  balance: function () {
    const res = sfCall("GET", "/get_balance");
    const d = res.data || {};
    return { ok: res.ok, error: res.error, balance: res.ok ? (d.current_balance !== undefined ? d.current_balance : d.balance) : null, res: res };
  },
  covers: function () { return true; },
  book: function (view, ctx) {
    const payload = {
      invoice: view.orderId,
      recipient_name: clip(view.name, 100),
      recipient_phone: view.phone,
      recipient_address: crAddress(view),
      cod_amount: ctx.cod,
      note: crInstruction(view, ctx.note),
      item_description: clip(view.products, 200),
      total_lot: Math.max(1, num(view.quantity, 1))
    };
    if (view.phone2) payload.alternative_phone = view.phone2;
    if (view.email) payload.recipient_email = view.email;
    let res = sfCall("POST", "/create_order", payload);
    let c = res.ok && res.data ? res.data.consignment : null;
    if (!res.ok && /already/i.test(res.error + " " + JSON.stringify(res.data || {}))) {
      const again = sfCall("GET", "/status_by_invoice/" + encodeURIComponent(view.orderId));
      if (again.ok) { c = { consignment_id: "", tracking_code: "", status: str(again.data.delivery_status) || "in_review" }; res = again; }
    }
    if (!res.ok || !c) return { ok: false, error: res.error || "unknown problem", res: res };
    return { ok: true, consignmentId: str(c.consignment_id), trackingCode: str(c.tracking_code), raw: str(c.status) || "in_review", res: res };
  },
  track: function (row) {
    const path = row.consignmentId ? "/status_by_cid/" + encodeURIComponent(row.consignmentId) : "/status_by_invoice/" + encodeURIComponent(row.orderId);
    const res = sfCall("GET", path);
    if (!res.ok) return { ok: false, error: res.error, res: res };
    return { ok: true, raw: str(res.data && res.data.delivery_status), res: res };
  },
  fraud: function (phone) {
    const res = sfCall("GET", "/fraud_check/score/" + encodeURIComponent(phone));
    if (!res.ok) return { ok: false, error: res.error, notConfigured: !!res.notConfigured, res: res };
    const d = (res.data && res.data.data && typeof res.data.data === "object") ? res.data.data : (res.data || {});
    return {
      ok: true, res: res,
      rec: {
        deliveredCount: numOrBlank(d.delivered_count), cancelledCount: numOrBlank(d.cancelled_count),
        deliveryRatio: numOrBlank(d.delivery_ratio), cancellationRatio: numOrBlank(d.cancellation_ratio),
        totalReports: numOrBlank(d.total_reports) === "" ? 0 : numOrBlank(d.total_reports),
        volumeBand: str(d.volume_band), score: numOrBlank(d.score), level: str(d.level),
        note: clip(Array.isArray(d.reasons) ? d.reasons.join("; ") : str(d.reasons), 300)
      }
    };
  }
};

/* =========================================================
   PATHAO  (UNVERIFIED against a live account: written from the public docs / SDKs)
========================================================= */
function pathaoToken(force) {
  if (!force) {
    const hit = cacheGet("pathao_token");
    if (hit) return { ok: true, token: hit };
  }
  const id = getSecret("PATHAO_CLIENT_ID");
  const secret = getSecret("PATHAO_CLIENT_SECRET");
  const email = getSecret("PATHAO_EMAIL");
  const pass = getSecret("PATHAO_PASSWORD");
  if (!id || !secret || !email || !pass) return { ok: false, error: "Pathao keys are not saved yet.", notConfigured: true };
  const res = crHttp("POST", crBase("pathao") + "/aladdin/api/v1/issue-token", { "Accept": "application/json" },
    { client_id: id, client_secret: secret, username: email, password: pass, grant_type: "password" });
  const token = res.data && res.data.access_token;
  if (!token) return { ok: false, code: res.code, error: "Pathao login failed: " + (res.error || "no token returned"), network: res.network };
  cachePut("pathao_token", token, Math.max(300, Math.min(20000, num(res.data.expires_in, 3600) - 300)));
  return { ok: true, token: token };
}

function paCall(method, path, payload) {
  let t = pathaoToken(false);
  if (!t.ok) return { ok: false, code: t.code || 0, error: t.error, notConfigured: t.notConfigured, network: t.network };
  const run = function (token) {
    return crHttp(method, crBase("pathao") + "/aladdin/api/v1" + path, { "Authorization": "Bearer " + token, "Accept": "application/json" }, payload);
  };
  let res = run(t.token);
  if (res.code === 401) {
    t = pathaoToken(true);
    if (t.ok) res = run(t.token);
  }
  return res;
}

function paList(res, idKey, nameKey) {
  const d = res.data && res.data.data;
  const arr = Array.isArray(d) ? d : (d && Array.isArray(d.data) ? d.data : []);
  return arr.map(function (x) { return { id: x[idKey], name: x[nameKey] }; }).filter(function (x) { return x.id !== undefined && x.name; });
}

function pathaoCities() {
  let rows = areasCached("pathao", "city", "0");
  if (rows.length) return rows;
  const res = paCall("GET", "/city-list");
  if (!res.ok) return [];
  return areasStore("pathao", "city", "0", "", paList(res, "city_id", "city_name"));
}

function pathaoZones(cityId, cityName) {
  let rows = areasCached("pathao", "zone", cityId);
  if (rows.length) return rows;
  const res = paCall("GET", "/cities/" + encodeURIComponent(cityId) + "/zone-list");
  if (!res.ok) return [];
  return areasStore("pathao", "zone", cityId, cityName, paList(res, "zone_id", "zone_name"));
}

function pathaoAreas(zoneId, zoneName) {
  let rows = areasCached("pathao", "area", zoneId);
  if (rows.length) return rows;
  const res = paCall("GET", "/zones/" + encodeURIComponent(zoneId) + "/area-list");
  if (!res.ok) return [];
  return areasStore("pathao", "area", zoneId, zoneName, paList(res, "area_id", "area_name"));
}

/* address -> {city, zone, area} ids (any may be missing: Pathao can still read the address text) */
function pathaoLocate(view) {
  const out = { city: "", zone: "", area: "", cityName: "", zoneName: "", areaName: "" };
  const district = view.district || detectDistrict(view.address, view.area);
  if (!district) return out;
  const cities = pathaoCities();
  const city = cities.filter(function (c) { return sameDistrict(c.name, district); })[0] || matchByName(district, cities);
  if (!city) return out;
  out.city = city.id; out.cityName = city.name;
  const text = view.address + " " + view.area;
  const zone = matchByName(text, pathaoZones(city.id, city.name));
  if (!zone) return out;
  out.zone = zone.id; out.zoneName = zone.name;
  const area = matchByName(text, pathaoAreas(zone.id, zone.name));
  if (area) { out.area = area.id; out.areaName = area.name; }
  return out;
}

const CR_PATHAO = {
  balance: function () {
    const res = paCall("GET", "/stores");
    return { ok: res.ok, error: res.error, balance: null, res: res };
  },
  covers: function () { return true; },
  book: function (view, ctx) {
    const cfg = courierCfg().couriers.pathao;
    const loc = ctx.area && ctx.area.pathao ? ctx.area.pathao : pathaoLocate(view);
    ctx.areaOut = ctx.areaOut || {};
    ctx.areaOut.pathao = loc;
    const payload = {
      store_id: num(cfg.storeId, 0) || cfg.storeId,
      merchant_order_id: view.orderId,
      recipient_name: clip(view.name, 100),
      recipient_phone: view.phone,
      recipient_address: crAddress(view),
      delivery_type: num(cfg.deliveryType, 48),
      item_type: 2,
      special_instruction: crInstruction(view, ctx.note),
      item_quantity: Math.max(1, num(view.quantity, 1)),
      item_weight: Math.max(0.5, num(view.weightKg, 0.5)),
      amount_to_collect: ctx.cod,
      item_description: clip(view.products, 200)
    };
    if (view.phone2) payload.recipient_secondary_phone = view.phone2;
    if (loc.city) payload.recipient_city = idVal(loc.city);
    if (loc.zone) payload.recipient_zone = idVal(loc.zone);
    if (loc.area) payload.recipient_area = idVal(loc.area);
    const res = paCall("POST", "/orders", payload);
    const d = res.data && res.data.data;
    if (!res.ok || !d || !d.consignment_id) return { ok: false, error: res.error || "Pathao did not return a consignment ID", res: res };
    return {
      ok: true, consignmentId: str(d.consignment_id), trackingCode: str(d.consignment_id), raw: str(d.order_status) || "Pending",
      fee: numOrBlank(d.delivery_fee), res: res, areaOut: ctx.areaOut
    };
  },
  track: function (row) {
    const res = paCall("GET", "/orders/" + encodeURIComponent(row.consignmentId) + "/info");
    if (!res.ok) return { ok: false, error: res.error, res: res };
    const d = (res.data && res.data.data) || {};
    return { ok: true, raw: str(crPick(d, ["order_status_slug", "order_status"])), res: res };
  },
  fraud: function (phone) {
    const res = paCall("POST", "/user/success", { phone: phone });
    if (!res.ok) return { ok: false, error: res.error, notConfigured: !!res.notConfigured, res: res };
    const raw = (res.data && res.data.data) || {};
    const d = raw.customer || raw;
    const total = numOrBlank(crPick(d, ["total_delivery", "total_parcels", "total"]));
    const ok = numOrBlank(crPick(d, ["successful_delivery", "success_delivery", "successful"]));
    if (total === "" || ok === "") return { ok: true, res: res, rec: { deliveredCount: "", cancelledCount: "", deliveryRatio: "", cancellationRatio: "", totalReports: 0, volumeBand: "none", score: "", level: "", note: "Pathao gave no counts for this number" } };
    const bad = Math.max(0, total - ok);
    return {
      ok: true, res: res,
      rec: {
        deliveredCount: ok, cancelledCount: bad,
        deliveryRatio: total ? Math.round(ok * 1000 / total) / 10 : "", cancellationRatio: total ? Math.round(bad * 1000 / total) / 10 : "",
        totalReports: 0, volumeBand: total ? (total >= 10 ? "high" : "low") : "none", score: "", level: "", note: "Pathao: " + ok + " of " + total + " parcels delivered"
      }
    };
  }
};

/* =========================================================
   REDX  (UNVERIFIED: paths from the public SDKs; needs one real test parcel)
========================================================= */
function rxCall(method, path, payload) {
  const token = getSecret("REDX_API_TOKEN");
  if (!token) return { ok: false, code: 0, error: "RedX token is not saved yet.", notConfigured: true };
  return crHttp(method, crBase("redx") + path, { "API-ACCESS-TOKEN": "Bearer " + token.replace(/^Bearer\s+/i, ""), "Accept": "application/json" }, payload);
}

function redxAreas(district) {
  let rows = areasCached("redx", "area", district);
  if (rows.length) return rows;
  const res = rxCall("GET", "/areas?district_name=" + encodeURIComponent(district));
  const arr = res.ok && res.data && Array.isArray(res.data.areas) ? res.data.areas : [];
  return areasStore("redx", "area", district, district, arr.map(function (a) { return { id: a.id, name: a.name }; }).filter(function (a) { return a.id !== undefined && a.name; }));
}

function redxLocate(view) {
  const district = view.district || detectDistrict(view.address, view.area);
  if (!district) return null;
  const list = redxAreas(district);
  const hit = matchByName(view.address + " " + view.area, list);
  return hit ? { id: hit.id, name: hit.name, district: district } : null;
}

const CR_REDX = {
  balance: function () {
    const res = rxCall("GET", "/pickup/stores");
    return { ok: res.ok, error: res.error, balance: null, res: res };
  },
  covers: function (view) { return !!redxLocate(view); },
  book: function (view, ctx) {
    const cfg = courierCfg().couriers.redx;
    const loc = (ctx.area && ctx.area.redx) || redxLocate(view);
    if (!loc) return { ok: false, error: "RedX needs a delivery area and none matched this address. Choose another courier or set the area.", res: {} };
    const payload = {
      customer_name: clip(view.name, 100),
      customer_phone: view.phone,
      delivery_area: loc.name,
      delivery_area_id: idVal(loc.id),
      customer_address: crAddress(view),
      merchant_invoice_id: view.orderId,
      cash_collection_amount: String(ctx.cod),
      parcel_weight: Math.round(Math.max(0.5, num(view.weightKg, 0.5)) * 1000),
      instruction: crInstruction(view, ctx.note),
      value: Math.max(1, Math.round(num(view.total, 1))),
      pickup_store_id: num(cfg.pickupStoreId, 0) || cfg.pickupStoreId,
      parcel_details_json: [{ name: clip(view.products, 60) || "Order", category: "general", value: Math.max(1, Math.round(num(view.total, 1))) }]
    };
    const res = rxCall("POST", "/parcel", payload);
    const id = res.data && (res.data.tracking_id || (res.data.parcel && res.data.parcel.tracking_id));
    if (!res.ok || !id) return { ok: false, error: res.error || "RedX did not return a tracking ID", res: res };
    return { ok: true, consignmentId: str(id), trackingCode: str(id), raw: "pickup-pending", res: res, areaOut: { redx: loc } };
  },
  track: function (row) {
    let res = rxCall("GET", "/parcel/info/" + encodeURIComponent(row.consignmentId));
    let raw = res.ok && res.data ? str(crPick(res.data.parcel || res.data, ["status"])) : "";
    if (!raw) {
      res = rxCall("GET", "/parcel/track/" + encodeURIComponent(row.consignmentId));
      const t = res.ok && res.data && Array.isArray(res.data.tracking) ? res.data.tracking : [];
      raw = t.length ? str(crPick(t[t.length - 1], ["message_en", "status", "message"])) : "";
      if (!res.ok) return { ok: false, error: res.error, res: res };
    }
    return { ok: true, raw: raw, res: res };
  },
  fraud: null
};

/* =========================================================
   ECOURIER  (written from eCourier's public API document v5.1; UNVERIFIED on a live account)
========================================================= */
function ecCall(path, payload) {
  const key = getSecret("ECOURIER_API_KEY");
  const secret = getSecret("ECOURIER_API_SECRET");
  const user = getSecret("ECOURIER_USER_ID");
  if (!key || !secret || !user) return { ok: false, code: 0, error: "eCourier keys are not saved yet.", notConfigured: true };
  const res = crHttp("POST", crBase("ecourier") + path, { "API-KEY": key, "API-SECRET": secret, "USER-ID": user, "Accept": "application/json" }, payload || {});
  if (res.ok && res.data && res.data.success === false) { res.ok = false; res.error = str(res.data.message) || res.error || "eCourier refused the request"; }
  return res;
}

function ecList(res) {
  const d = res.data;
  if (Array.isArray(d)) return d;
  if (d && Array.isArray(d.data)) return d.data;
  return [];
}

function ecName(x) { return typeof x === "string" ? x : str(crPick(x, ["name", "area", "thana", "city", "title"])); }

function ecourierLocate(view) {
  const district = view.district || detectDistrict(view.address, view.area);
  if (!district) return null;
  let cities = areasCached("ecourier", "city", "0");
  if (!cities.length) {
    const r = ecCall("/city-list");
    cities = areasStore("ecourier", "city", "0", "", ecList(r).map(function (x) { const n = ecName(x); return { id: n, name: n }; }).filter(function (x) { return x.name; }));
  }
  const city = cities.filter(function (c) { return sameDistrict(c.name, district); })[0] || matchByName(district, cities);
  if (!city) return null;
  let thanas = areasCached("ecourier", "thana", city.name);
  if (!thanas.length) {
    const r = ecCall("/thana-list", { city: city.name });
    thanas = areasStore("ecourier", "thana", city.name, city.name, ecList(r).map(function (x) { const n = ecName(x); return { id: n, name: n }; }).filter(function (x) { return x.name; }));
  }
  const text = view.address + " " + view.area;
  const thana = matchByName(text, thanas);
  if (!thana) return null;
  let areas = areasCached("ecourier", "area", city.name + "|" + thana.name);
  if (!areas.length) {
    const r = ecCall("/postcode-list", { city: city.name, thana: thana.name });
    areas = areasStore("ecourier", "area", city.name + "|" + thana.name, thana.name, ecList(r).map(function (x) {
      return { id: str(crPick(x, ["postcode", "post_code", "zip"])), name: ecName(x) };
    }).filter(function (x) { return x.name; }));
  }
  const area = matchByName(text, areas) || areas[0];
  return { city: city.name, thana: thana.name, area: area ? area.name : thana.name, zip: area ? area.id : "" };
}

const CR_ECOURIER = {
  balance: function () {
    const res = ecCall("/packages");
    return { ok: res.ok, error: res.error, balance: null, res: res };
  },
  covers: function (view) { return !!ecourierLocate(view); },
  book: function (view, ctx) {
    const cfg = courierCfg().couriers.ecourier;
    const loc = (ctx.area && ctx.area.ecourier) || ecourierLocate(view);
    if (!loc) return { ok: false, error: "eCourier needs city, thana and area, and none matched this address. Choose another courier.", res: {} };
    const payload = {
      recipient_name: clip(view.name, 40), recipient_mobile: view.phone,
      recipient_city: clip(loc.city, 40), recipient_thana: clip(loc.thana, 40), recipient_area: clip(loc.area, 40),
      recipient_address: clip(crAddress(view), 40), package_code: cfg.packageCode,
      product_price: ctx.cod, payment_method: ctx.cod > 0 ? "COD" : "MPAY",
      recipient_zip: loc.zip || undefined, parcel_type: "BOX", product_id: view.orderId,
      number_of_item: Math.max(1, num(view.quantity, 1)), special_instruction: crInstruction(view, ctx.note),
      comments: clip(view.products, 100)
    };
    if (view.phone2) payload.recipient_alt_mobile = view.phone2;
    const res = ecCall("/order-place", payload);
    const id = res.data && crPick(res.data, ["ID", "id", "ecr", "tracking"]);
    if (!res.ok || !id) return { ok: false, error: res.error || "eCourier did not return an ID", res: res };
    return { ok: true, consignmentId: str(id), trackingCode: str(id), raw: "Initiated", res: res, areaOut: { ecourier: loc } };
  },
  track: function (row) {
    const res = ecCall("/track", { ecr: row.consignmentId });
    if (!res.ok) return { ok: false, error: res.error, res: res };
    const q = res.data && (res.data.query_data || res.data.data || res.data);
    const first = Array.isArray(q) ? q[q.length - 1] : q;
    return { ok: true, raw: str(crPick(first || {}, ["status", "order_status", "delivery_status"])), res: res };
  },
  fraud: function (phone) {
    const res = ecCall("/fraud-status-check", { number: phone });
    if (!res.ok) return { ok: false, error: res.error, notConfigured: !!res.notConfigured, res: res };
    const s = str(crPick(res.data || {}, ["customer_status", "status", "message"]));
    const warn = /warning/i.test(s);
    const verified = /verified/i.test(s);
    return {
      ok: true, res: res,
      rec: {
        deliveredCount: "", cancelledCount: "", deliveryRatio: "", cancellationRatio: "",
        totalReports: warn ? 1 : 0, volumeBand: verified ? "verified" : "none", score: "", level: warn ? "high" : (verified ? "low" : ""),
        note: "eCourier: " + (s || "no answer")
      }
    };
  }
};

const CR = { steadfast: CR_STEADFAST, pathao: CR_PATHAO, redx: CR_REDX, ecourier: CR_ECOURIER };

/* run a courier method with the shared health bookkeeping */
function crRun(id, what, fn) {
  let out;
  try { out = fn(); } catch (error) { out = { ok: false, error: error && error.message ? error.message : String(error) }; }
  if (out && out.res) courierHealthNote(id, out.res.network !== undefined || out.res.ok !== undefined ? out.res : out, what);
  else if (out && out.ok === false) courierHealthNote(id, out, what);
  return out;
}

/* =========================================================
   FRAUD / RISK  -  a signal for the owner, never an automatic rejection.
   One cache row per phone + courier, so every courier's own opinion is kept.
   "No data" is shown as "new / unknown", never as "safe".
========================================================= */
const RISK_LEVELS = ["low", "medium", "high", "new"];

function daysSince(text) {
  const t = text ? new Date(String(text).replace(" ", "T")).getTime() : 0;
  return t ? (new Date().getTime() - t) / 86400000 : 9999;
}

function numOrBlank(v) {
  if (v === null || v === undefined || v === "") return "";
  const n = Number(v);
  return isNaN(n) ? "" : n;
}

function riskCacheGet(phone, source) {
  if (!phone) return null;
  const row = T.customerRisk.find(function (r) { return r.phone === phone && (r.source || "steadfast") === (source || "steadfast"); });
  if (!row || daysSince(row.checkedAt) > 30) return null;
  return row;
}

function riskRowsFor(phone) {
  if (!phone) return [];
  return T.customerRisk.filter(function (r) { return r.phone === phone && daysSince(r.checkedAt) <= 30; });
}

function fraudCouriers() {
  const cfg = courierCfg();
  return crActive().filter(function (id) {
    return COURIER_DEF[id].fraud && CR[id] && CR[id].fraud && (!cfg.fraudCouriers.length || cfg.fraudCouriers.indexOf(id) !== -1);
  });
}

/* ask the couriers (or the cache) about one phone. only: a single courier id for an individual check */
function fraudLookup(phone, opts) {
  opts = opts || {};
  const started = new Date().getTime();
  const out = [];
  let ids = fraudCouriers();
  if (opts.only) ids = ids.filter(function (i) { return i === opts.only; });
  ids.forEach(function (id) {
    const name = courierNameOf(id);
    if (opts.budgetMs && new Date().getTime() - started > opts.budgetMs) { out.push({ courier: id, name: name, ok: false, skipped: true, error: "skipped (time)" }); return; }
    const cached = riskCacheGet(phone, id);
    if (cached && !opts.force && daysSince(cached.checkedAt) < RISK_CACHE_DAYS) { out.push({ courier: id, name: name, ok: true, fromCache: true, state: cached.state }); return; }
    const f = crRun(id, "fraud check", function () { return CR[id].fraud(phone); });
    if (!f.ok) { out.push({ courier: id, name: name, ok: false, error: f.error }); return; }
    const rec = Object.assign({ phone: phone, checkedAt: nowStr(), source: id }, f.rec);
    const empty = rec.deliveryRatio === "" && rec.cancellationRatio === "" && !rec.totalReports && (rec.volumeBand === "" || rec.volumeBand === "none") && !rec.level;
    rec.state = empty ? "nodata" : "ok";
    const existing = T.customerRisk.find(function (r) { return r.phone === phone && (r.source || "steadfast") === id; });
    if (existing) T.customerRisk.update(existing._row, rec);
    else T.customerRisk.append(rec);
    out.push({ courier: id, name: name, ok: true, fromCache: false, state: rec.state });
  });
  return out;
}

/* local history + blocklist + every courier's cached opinion  ->  { score, level, notes } */
function riskCompute(order, rows) {
  const phone = normalizePhone(order.phone);
  const addr = squash(str(order.address)).toLowerCase();
  const now = new Date().getTime();
  const st = { total: 0, delivered: 0, cancelled: 0, returned: 0, last24h: 0, addrBad: 0 };
  rows.forEach(function (r) {
    if (r.orderId === order.orderId || boolOf(r.trashed, false)) return;
    if (normalizePhone(r.phone) === phone) {
      st.total++;
      const s = r.status || "New";
      if (s === "Delivered") st.delivered++;
      else if (s === "Cancelled") st.cancelled++;
      else if (s === "Returned") st.returned++;
      const t = r.timestamp ? new Date(r.timestamp).getTime() : 0;
      if (t && now - t < 86400000) st.last24h++;
    } else if (addr.length >= 12 && squash(str(r.address)).toLowerCase() === addr && (r.status === "Cancelled" || r.status === "Returned")) {
      st.addrBad++;
    }
  });

  let score = 0;
  let signals = st.total;
  const notes = [];
  const flag = phone ? T.customerFlags.findBy("phone", phone) : null;
  if (flag && flag.blocked) { score += 60; signals++; notes.push("Blocked in Customers" + (flag.blockReason ? ": " + flag.blockReason : "")); }
  if (flag && flag.autoFlag) { score += 20; signals++; notes.push("Auto-flagged: " + flag.autoFlag); }
  if (st.cancelled) { score += Math.min(30, st.cancelled * 10); notes.push(st.cancelled + " earlier cancelled order(s)"); }
  if (st.returned) { score += Math.min(36, st.returned * 18); notes.push(st.returned + " earlier returned order(s)"); }
  if (st.last24h >= 2) { score += 15; notes.push(st.last24h + " other orders from this number in 24h"); }
  if (st.addrBad) { score += 15; notes.push("Same address was on a cancelled/returned order from another number"); }
  if (st.delivered) { score -= Math.min(20, st.delivered * 10); notes.push(st.delivered + " earlier delivered order(s)"); }

  /* every courier's opinion: take the WORST one as the penalty (they overlap, so never add them up) */
  let worst = 0;
  let anyGood = false;
  riskRowsFor(phone).forEach(function (cr) {
    const nm = courierNameOf(cr.source || "steadfast");
    if (cr.state === "ok") {
      signals++;
      const cancel = cr.cancellationRatio;
      let p = 0;
      if (cancel !== "" && cancel >= 60) { p = 35; notes.push(nm + ": " + cancel + "% of this customer's parcels were cancelled"); }
      else if (cancel !== "" && cancel >= 40) { p = 20; notes.push(nm + ": " + cancel + "% cancelled"); }
      else if (cancel !== "" && cancel >= 25) { p = 10; notes.push(nm + ": " + cancel + "% cancelled"); }
      else if (cancel !== "" && cancel <= 10 && cr.volumeBand && cr.volumeBand !== "none") { anyGood = true; notes.push(nm + ": good delivery record"); }
      if (cr.totalReports > 0) { p += 25; notes.push(nm + ": warning / " + cr.totalReports + " fraud report(s)"); }
      if (cr.level === "high" && p < 30) p = 30;
      worst = Math.max(worst, p);
    } else if (cr.state === "nodata") {
      notes.push(nm + " has no record of this number");
    }
  });
  score += worst;
  if (!worst && anyGood) score -= 10;

  score = Math.max(0, Math.min(100, score));
  let level;
  if (signals === 0) { level = "new"; notes.unshift("No history yet - treat as unknown, not as safe"); }
  else level = score >= 60 ? "high" : (score >= 30 ? "medium" : "low");
  return { score: score, level: level, notes: notes };
}

function riskAssess(orderId) {
  const row = findOrderRow(orderId);
  if (!row) return null;
  const rows = T.orders.readAll();
  const r = riskCompute(row, rows);
  T.orders.update(row._row, { riskScore: r.score, riskLevel: r.level, riskNotes: clip(r.notes.join(" | "), 480) });
  return r;
}

function riskSourcesView(phone) {
  return riskRowsFor(phone).map(function (cr) {
    return {
      courier: cr.source || "steadfast", name: courierNameOf(cr.source || "steadfast"), state: cr.state, checkedAt: cr.checkedAt,
      deliveredCount: cr.deliveredCount, cancelledCount: cr.cancelledCount, deliveryRatio: cr.deliveryRatio,
      cancellationRatio: cr.cancellationRatio, totalReports: cr.totalReports, volumeBand: cr.volumeBand, level: cr.level, note: cr.note
    };
  });
}

/* all couriers together: sum of the counted parcels */
function riskCombined(sources) {
  let d = 0, c = 0, any = false;
  sources.forEach(function (s) {
    if (s.state !== "ok" || s.deliveredCount === "" || s.cancelledCount === "") return;
    any = true; d += num(s.deliveredCount, 0); c += num(s.cancelledCount, 0);
  });
  if (!any) return null;
  const total = d + c;
  return { delivered: d, cancelled: c, total: total, deliveryRatio: total ? Math.round(d * 1000 / total) / 10 : "", cancellationRatio: total ? Math.round(c * 1000 / total) / 10 : "" };
}

function riskView(view) {
  const sources = riskSourcesView(normalizePhone(view.phone));
  return {
    score: view.riskScore, level: view.riskLevel, notes: view.riskNotes ? view.riskNotes.split(" | ") : [],
    sources: sources, combined: riskCombined(sources),
    couriers: fraudCouriers().map(function (id) { return { id: id, name: courierNameOf(id) }; })
  };
}

function riskCheckAdmin(body) {
  requirePerm("orders.view");
  const row = findOrderRow(body.orderId);
  if (!row) fail("Order not found.", "not_found");
  const phone = normalizePhone(row.phone);
  let note = "";
  let results = [];
  if (boolOf(body.courier, true)) {
    if (!fraudCouriers().length) note = "No courier with a fraud check is set up. Open Settings > Couriers and save the keys.";
    else results = fraudLookup(phone, { force: boolOf(body.force, false), only: str(body.only) || "" });
    results.filter(function (r) { return !r.ok; }).forEach(function (r) { note += (note ? " " : "") + r.name + ": " + r.error + "."; });
  }
  riskAssess(row.orderId);
  const fresh = findOrderRow(row.orderId);
  return { success: true, risk: riskView(orderView(fresh)), results: results, courierNote: note };
}

/* =========================================================
   CHOOSING A COURIER  (auto-pick, with a reason you can read)
========================================================= */
function canonDistrict(name) {
  const x = normText(name);
  for (let i = 0; i < BD_DISTRICTS.length; i++) {
    if (BD_DISTRICTS[i].map(normText).indexOf(x) !== -1) return BD_DISTRICTS[i][0];
  }
  return str(name);
}

function courierIdOf(value) {
  const id = str(value).toLowerCase().trim();
  return COURIER_IDS.indexOf(id) !== -1 ? id : "";
}

function parcelOutcome(r) {
  const cs = r.courierStatus;
  if (cs === "delivered" || cs === "partial_delivered" || r.status === "Delivered") return "good";
  if (cs === "returned" || cs === "returning" || cs === "cancelled" || r.status === "Returned") return "bad";
  return "";
}

/* per courier + district: how many parcels were delivered vs came back (from YOUR order history) */
function districtStats(rows) {
  const stats = {};
  rows.forEach(function (r) {
    const id = courierIdOf(r.courier);
    if (!id || boolOf(r.trashed, false)) return;
    const o = parcelOutcome(r);
    if (!o) return;
    const d = canonDistrict(r.district || detectDistrict(r.address, r.area));
    if (!d) return;
    const key = id + "|" + d;
    stats[key] = stats[key] || { good: 0, bad: 0 };
    stats[key][o === "good" ? "good" : "bad"]++;
  });
  return stats;
}

/* pickCourier(view, ctx): ctx.rows / ctx.stats are filled once and reused for bulk work */
function pickCourier(view, ctx) {
  ctx = ctx || {};
  const cfg = courierCfg();
  const active = crActive();
  const pref = courierIdOf(view.courierPref);
  if (pref) {
    if (active.indexOf(pref) !== -1) return { courier: pref, reason: "Chosen on this order" };
    return { courier: "", reason: courierNameOf(pref) + " is chosen on this order but is not set up or is switched off" };
  }
  if (cfg.rule !== "auto") {
    if (active.indexOf(cfg.rule) !== -1) return { courier: cfg.rule, reason: "Fixed in Settings > Couriers" };
    /* fixed courier is off: fall through to auto so nothing is blocked */
  }
  if (!active.length) return { courier: "", reason: "No courier is set up yet (Settings > Couriers)" };

  const order = cfg.priority.filter(function (id) { return active.indexOf(id) !== -1; }).concat(active.filter(function (id) { return cfg.priority.indexOf(id) === -1; }));
  const district = canonDistrict(view.district || detectDistrict(view.address, view.area));
  const covered = order.filter(function (id) { try { return CR[id].covers(view); } catch (error) { return false; } });
  const pool = covered.length ? covered : order;
  let reason = covered.length && covered.length < order.length
    ? "covers this address (" + covered.map(courierNameOf).join(", ") + ")"
    : "first in your priority list";
  let pick = pool[0];

  if (district) {
    if (!ctx.stats) ctx.stats = districtStats(ctx.rows || T.orders.readAll());
    const rate = function (id) {
      const s = ctx.stats[id + "|" + district];
      if (!s || s.good + s.bad < 5) return null;
      return Math.round(s.good * 100 / (s.good + s.bad));
    };
    let best = null;
    pool.forEach(function (id) {
      const r = rate(id);
      if (r !== null && (!best || r > best.rate)) best = { id: id, rate: r };
    });
    const lead = rate(pool[0]);
    if (best && best.id !== pool[0] && (lead === null || best.rate - lead >= 10)) {
      const s = ctx.stats[best.id + "|" + district];
      reason = best.rate + "% of your " + district + " parcels were delivered by " + courierNameOf(best.id) + " (" + (s.good + s.bad) + " parcels)" + (lead !== null ? " vs " + lead + "% for " + courierNameOf(pool[0]) : "");
      pick = best.id;
    } else if (lead !== null && pick === pool[0]) {
      reason += "; " + lead + "% delivered in " + district;
    }
  }
  return { courier: pick, reason: courierNameOf(pick) + ": " + reason };
}

function courierPlan(body) {
  requirePerm("orders.courier");
  const ids = listOf(body.orderIds).slice(0, 200);
  const ctx = { rows: T.orders.readAll() };
  const started = new Date().getTime();
  const plans = ids.map(function (id) {
    const row = findOrderRow(id);
    if (!row) return { orderId: id, courier: "", reason: "Order not found" };
    const view = orderView(row);
    if (new Date().getTime() - started > 200000) return { orderId: id, courier: "", reason: "Too many at once - run the rest again" };
    const p = pickCourier(view, ctx);
    return { orderId: id, courier: p.courier, courierName: courierNameOf(p.courier), reason: p.reason, district: view.district || detectDistrict(view.address, view.area) };
  });
  return { success: true, plans: plans, active: crActive().map(function (id) { return { id: id, name: courierNameOf(id) }; }) };
}

/* =========================================================
   BOOKING
========================================================= */
function courierIsOpen(r) {
  const id = courierIdOf(r.courier);
  if (!id || !CR[id] || !r.courierBookedAt || boolOf(r.trashed, false)) return false;
  if (COURIER_FINAL.indexOf(r.courierStatus) !== -1) return false;
  if (["Delivered", "Cancelled", "Returned"].indexOf(r.status || "New") !== -1) return false;
  return daysSince(r.courierBookedAt) < 75;
}

function courierBookOne(row, opts) {
  opts = opts || {};
  const view = orderView(row);
  if (view.trashed) fail("This order is in the trash.");
  if (view.consignmentId || (view.courier && view.courierBookedAt)) fail("This order is already booked with " + (view.courierName || "a courier") + ".", "already_booked");
  if (["New", "Confirmed", "Processing"].indexOf(view.status) === -1) fail("Only New, Confirmed or Processing orders can be booked.");
  if (view.delivery === "Pickup") fail("Pickup orders do not need a courier.");
  const phone = normalizePhone(view.phone);
  if (!isBdMobile(phone)) fail("The customer's phone number does not look right. Fix it first.");
  if (str(view.address).length < 5) fail("The delivery address is too short.");
  if (view.payment === "bKash" && view.paymentStatus === "Pending verification") {
    fail("Verify the bKash payment first (set it to Paid) so the cash to collect is right.", "payment");
  }
  if (view.riskLevel === "high" && !opts.confirmRisk) {
    fail("This order is marked high risk (" + view.riskNotes + "). Confirm to book anyway.", "risk_confirm");
  }

  let id = courierIdOf(opts.courier);
  let reason = id ? "Chosen by you" : "";
  if (!id) { const p = pickCourier(view, opts.ctx); id = p.courier; reason = p.reason; }
  if (!id) fail("No courier could be chosen: " + reason + ".", "no_courier");
  if (!CR[id]) fail(courierNameOf(id) + " is not supported yet.", "not_supported");
  if (!crReady(id)) fail("Save the " + courierNameOf(id) + " keys and settings first (Settings > Couriers).", "not_configured");

  const cod = crCod(view, opts.codAmount);
  const ctx = { cod: cod, note: opts.note, area: view.courierArea || {} };
  const r = crRun(id, "booking " + view.orderId, function () { return CR[id].book(view, ctx); });
  if (!r.ok) {
    courierLogAdd(id, view.orderId, "booking failed", r.error + (r.res && r.res.raw ? " | " + r.res.raw : ""));
    fail(courierNameOf(id) + " did not accept this order: " + (r.error || "unknown problem") + ". Nothing was booked; you can book by hand and paste the tracking code.", "courier_error");
  }

  const result = withLock(function () {
    const fresh = findOrderRow(view.orderId);
    const from = fresh.status || "New";
    const areaMerged = Object.assign({}, fresh.courierArea && typeof fresh.courierArea === "object" ? fresh.courierArea : {}, r.areaOut || {});
    const patch = {
      courier: id, consignmentId: r.consignmentId, trackingCode: r.trackingCode || fresh.trackingCode,
      courierStatus: normStatus(id, r.raw) || "booked", courierRaw: clip(r.raw, 60), courierBookedAt: nowStr(), updatedAt: nowStr(),
      courierFee: r.fee === undefined ? "" : r.fee, courierArea: areaMerged,
      codOverride: cod, /* remember exactly what the courier was told to collect */
      district: fresh.district || detectDistrict(fresh.address, fresh.area)
    };
    let to = "";
    if (!opts.keepStatus && from !== "Shipped") { to = "Shipped"; patch.status = "Shipped"; }
    T.orders.update(fresh._row, patch);
    addHistory(view.orderId, "Courier booked", "", courierNameOf(id), "COD " + cod + (patch.trackingCode ? ", tracking " + patch.trackingCode : "") + " - " + reason, false);
    if (to) addHistory(view.orderId, "Status changed", from, to, "Booked with " + courierNameOf(id), true);
    logActivity("courier.book", view.orderId, courierNameOf(id) + ", COD " + cod);
    return { from: from, to: to, row: Object.assign({}, fresh, patch) };
  });
  markBizDirty();

  let updated = orderView(result.row);
  let notified = { email: false, whatsapp: false };
  if (result.to && opts.notify !== false) {
    notified = notifyStatusChange(updated, result.from);
    if (notified.email || notified.whatsapp) {
      const again = findOrderRow(updated.orderId);
      if (again) { T.orders.update(again._row, { notifiedKey: notifyKeyOf(again) }); updated = orderView(findOrderRow(updated.orderId)); }
    }
  }
  return { order: updated, codAmount: cod, notified: notified, courier: id, reason: reason };
}

function courierBook(body) {
  requirePerm("orders.courier");
  const row = findOrderRow(body.orderId);
  if (!row) fail("Order not found.", "not_found");
  const r = courierBookOne(row, {
    courier: body.courier, codAmount: body.codAmount, note: body.note, confirmRisk: boolOf(body.confirmRisk, false),
    keepStatus: boolOf(body.keepStatus, false), notify: boolOf(body.notify, true)
  });
  return { success: true, order: r.order, codAmount: r.codAmount, notified: r.notified, whatsapp: whatsappLinkFor(r.order), courier: r.courier, reason: r.reason };
}

/* many at once. body: { orderIds, courier: "auto"|id, perOrder: {orderId: courierId}, confirmRisk, keepStatus, notify } */
function courierBulkBook(body) {
  requirePerm("orders.courier");
  const ids = listOf(body.orderIds).map(str).filter(Boolean).slice(0, 60);
  if (!ids.length) fail("Select at least one order.");
  const started = new Date().getTime();
  const ctx = { rows: T.orders.readAll() };
  const per = body.perOrder && typeof body.perOrder === "object" ? body.perOrder : {};
  const results = [];
  for (let i = 0; i < ids.length; i++) {
    if (new Date().getTime() - started > 250000) { results.push({ orderId: ids[i], ok: false, error: "Stopped to stay inside the time limit - press Book again for the rest." }); continue; }
    try {
      const row = findOrderRow(ids[i]);
      if (!row) throw new Error("Order not found.");
      const choice = courierIdOf(per[ids[i]]) || courierIdOf(body.courier);
      const r = courierBookOne(row, { courier: choice, ctx: ctx, confirmRisk: boolOf(body.confirmRisk, false), keepStatus: boolOf(body.keepStatus, false), notify: boolOf(body.notify, true) });
      results.push({ orderId: ids[i], ok: true, courier: r.courier, courierName: courierNameOf(r.courier), reason: r.reason, tracking: r.order.trackingCode, cod: r.codAmount });
    } catch (error) {
      results.push({ orderId: ids[i], ok: false, error: error && error.message ? error.message : String(error), code: error && error.code });
    }
  }
  return { success: true, results: results, booked: results.filter(function (r) { return r.ok; }).length };
}

/* =========================================================
   STATUS UPDATES  (poll, push, apply)
========================================================= */
const COURIER_EVENT_TEXT = {
  picked: ["has been picked up by the courier", "Your parcel is on its way to our delivery hub."],
  out: ["is out for delivery today", "Please keep your phone switched on and the cash ready if you pay on delivery."],
  hold: ["is on hold with the courier", "The courier could not complete the delivery yet. They may call you, or message us on WhatsApp and we will sort it out."],
  returning: ["is on its way back to us", "The delivery could not be completed. Please contact us if you still want your order."],
  returned: ["has come back to us", "Please contact us if you still want your order."],
  delivered: ["has been delivered", "We hope you love it! Thank you for shopping with us."],
  partial_delivered: ["has been partly delivered", "If something looks wrong, please contact us."]
};

function sendCourierEventEmail(view, ds) {
  const settings = getSettings();
  const t = COURIER_EVENT_TEXT[ds];
  if (!t || !settings.customerEmailEnabled || !view.email || !isEmail(view.email)) return false;
  const url = trackUrl(view);
  const first = escapeHtml((view.name || "").split(" ")[0] || "there");
  const body = '<p style="font-size:14px;line-height:1.6;margin:0 0 12px">Hi ' + first + ', your order <b>' + escapeHtml(view.orderId) + '</b> ' + escapeHtml(t[0]) + '.</p>' +
    '<p style="font-size:14px;line-height:1.6;margin:0 0 16px">' + escapeHtml(t[1]) + '</p>' +
    (view.trackingCode ? '<p style="font-size:13px;color:#817682;margin:0 0 4px">Tracking ID: <b>' + escapeHtml(view.trackingCode) + '</b> (' + escapeHtml(view.courierName || "courier") + ')</p>' : '') +
    '<p style="margin:22px 0 0;text-align:center"><a href="' + escapeHtml(url) + '" style="background:#9c82aa;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:999px;font-size:14px;display:inline-block">Track your order</a></p>';
  const res = sendEmail({
    to: view.email, subject: "Your order " + view.orderId + " " + t[0] + " - " + settings.storeName,
    html: emailShell("Parcel update", body, settings),
    text: "Your order " + view.orderId + " " + t[0] + ". " + t[1] + "\nTrack: " + url + "\n- " + settings.storeName,
    replyTo: settings.email, event: "customer.courier." + ds, ref: view.orderId
  });
  return res.ok;
}

function notifyKeyOf(row) {
  return (row.status || "New") + "|" + (row.courierStatus || "");
}

let _notifyCfg = null;
function needsNotifyOf(row) {
  if (boolOf(row.trashed, false)) return false;
  if (!_notifyCfg) _notifyCfg = { statuses: listOf(getSettings().customerNotifyStatuses), events: courierCfg().notifyEvents };
  const relevant = _notifyCfg.statuses.indexOf(row.status) !== -1 || (row.courierStatus && _notifyCfg.events.indexOf(row.courierStatus) !== -1);
  if (!relevant) return false;
  if (daysSince(row.updatedAt || row.timestamp) > 7) return false; /* old orders from before this feature are not flagged */
  return str(row.notifiedKey) !== notifyKeyOf(row);
}

function courierAfterStatus(view) {
  if (view && (view.status === "Returned" || (view.status === "Cancelled" && view.courierBookedAt))) flagRepeatReturner(view.phone, view.name);
}

function courierApplyStatus(orderId, ds, raw, via) {
  if (!ds) return null;
  const out = withLock(function () {
    const row = findOrderRow(orderId);
    if (!row || (row.courierStatus === ds && (!raw || row.courierRaw === clip(raw, 60)))) return null;
    const from = row.status || "New";
    const changedKey = row.courierStatus !== ds;
    const patch = { courierStatus: ds, courierRaw: clip(raw, 60), updatedAt: nowStr() };
    let to = "";
    if ((ds === "delivered" || ds === "partial_delivered") && ["Confirmed", "Processing", "Shipped"].indexOf(from) !== -1) {
      to = "Delivered";
      patch.status = "Delivered";
    } else if (ds === "cancelled" && ["New", "Confirmed", "Processing", "Shipped"].indexOf(from) !== -1) {
      /* cancelled in the courier's panel: cancel the order here too, give the stock and coupon back */
      to = "Cancelled";
      patch.status = "Cancelled";
      patch.cancelReason = "Cancelled at " + courierNameOf(row.courier);
      if (restockOrder(row, orderView(row), "Order " + row.orderId + " cancelled at courier")) patch.stockApplied = "restocked";
      if (row.coupon) couponAdjustUsed(row.coupon, -1);
    }
    T.orders.update(row._row, patch);
    if (changedKey) {
      let note = courierNameOf(row.courier) + " (" + via + "): " + (COURIER_TEXT[ds] || ds) + (raw ? " [" + clip(raw, 60) + "]" : "");
      if (ds === "partial_delivered") note += " - check the amount collected";
      if (ds === "returned") note += " - mark the order Returned yourself once the parcel is back, so stock and returns are handled";
      if (ds === "cancelled" && to) note += " - the order was cancelled here too and stock was given back";
      else if (ds === "cancelled") note += " - check this order yourself";
      if (ds === "hold" || ds === "exceptional") note += " - needs your attention";
      addHistory(row.orderId, "Courier update", to ? from : "", to || ds, note, !!to);
      if (to) logActivity("order.status", row.orderId, from + " -> " + to + " (courier)");
    }
    return { orderId: row.orderId, from: from, to: to, changedKey: changedKey, fresh: Object.assign({}, row, patch) };
  });
  if (!out) return null;
  markBizDirty();
  if (out.changedKey) {
    try {
      let told = false;
      const view = orderView(out.fresh);
      if (out.to) { const n = notifyStatusChange(view, out.from); told = n.email || n.whatsapp; }
      else if (courierCfg().notifyEvents.indexOf(ds) !== -1) told = sendCourierEventEmail(view, ds);
      if (told) T.orders.update(findOrderRow(orderId)._row, { notifiedKey: notifyKeyOf(out.fresh) });
      if (ds === "returning" || ds === "returned" || ds === "cancelled") flagRepeatReturner(out.fresh.phone, out.fresh.name);
    } catch (error) { console.error(error); }
  }
  return out;
}

/* poll every courier for parcels that are still moving.
   Politeness: only open parcels, at most COURIER_PER_RUN per run (round-robin), a courier that is down is skipped. */
function courierSyncRun() {
  const active = crActive();
  if (!active.length) return { checked: 0, changed: 0, skipped: "no courier set up" };
  const started = new Date().getTime();
  const open = T.orders.readAll().filter(function (r) { return courierIsOpen(r) && active.indexOf(courierIdOf(r.courier)) !== -1; }).sort(function (a, b) {
    return String(a.courierBookedAt).localeCompare(String(b.courierBookedAt));
  });
  if (!open.length) return { checked: 0, changed: 0, open: 0 };
  const cursor = num(getProp("COURIER_CURSOR", "0"), 0) % open.length;
  const take = Math.min(COURIER_PER_RUN, open.length);
  let checked = 0, changed = 0;
  const down = {};
  const problems = [];
  for (let i = 0; i < take; i++) {
    if (new Date().getTime() - started > 240000) break;
    const row = open[(cursor + i) % open.length];
    const id = courierIdOf(row.courier);
    if (down[id]) continue;
    checked++;
    const t = crRun(id, "status " + row.orderId, function () { return CR[id].track(row); });
    if (!t.ok) {
      const res = t.res || {};
      if (res.network || res.code === 401 || res.code === 403 || res.code === 429 || res.code >= 500) {
        courierLogAdd(id, row.orderId, "sync stopped", t.error);
        problems.push(courierNameOf(id) + ": " + t.error);
        down[id] = true;
      } else courierLogAdd(id, row.orderId, "status check failed", t.error);
      continue;
    }
    const ds = normStatus(id, t.raw);
    if (ds && (ds !== row.courierStatus || clip(t.raw, 60) !== row.courierRaw)) {
      if (courierApplyStatus(row.orderId, ds, t.raw, "sync")) changed++;
    } else if (!ds && t.raw) {
      courierLogAdd(id, row.orderId, "unknown status", t.raw);
    }
  }
  setProp("COURIER_CURSOR", String((cursor + checked) % Math.max(open.length, 1)));
  const h = courierHealthAll();
  setProp("COURIER_SYNC", JSON.stringify({ at: nowStr(), checked: checked, changed: changed, open: open.length }));
  return { checked: checked, changed: changed, open: open.length, problems: problems };
}

function courierSyncAdmin() {
  requirePerm("orders.courier");
  const r = courierSyncRun();
  if (r.changed) markBizDirty();
  return Object.assign({ success: true }, r);
}

function courierHealthRun(id) {
  if (!CR[id] || !crReady(id)) return { ok: false, error: "Not set up yet", notConfigured: true };
  const r = crRun(id, "test", function () { return CR[id].balance(); });
  if (!r.ok) courierLogAdd(id, "", "selftest failed", r.error);
  courierHealthSet(id, { selfTestAt: nowStr(), selfTestOk: !!r.ok, balance: r.balance === undefined ? null : r.balance });
  return { ok: !!r.ok, error: r.error, balance: r.balance };
}

function courierHealthAdmin(body) {
  requirePerm("orders.courier");
  const id = courierIdOf(body && body.courier);
  let test = null;
  if (id && boolOf(body.run, false)) test = courierHealthRun(id);
  return { success: true, courier: id, test: test, health: courierHealthAll(), open: T.orders.readAll().filter(courierIsOpen).length, sync: (function () { try { return JSON.parse(getProp("COURIER_SYNC", "{}")); } catch (e) { return {}; } })(), trigger: courierTriggerStatus() };
}

/* hourly trigger: poll open parcels, a daily self-test, the daily problem-parcel digest */
function courierTick() {
  resetRequestState();
  try {
    if (crActive().length) {
      const r = courierSyncRun();
      if (r.changed) markBizDirty();
      crActive().forEach(function (id) {
        if (daysSince((courierHealthAll()[id] || {}).selfTestAt) > 0.9) courierHealthRun(id);
      });
    }
    courierDigestMaybe();
  } catch (error) {
    console.error("courierTick: " + error);
    courierLogAdd("", "", "tick crashed", error && error.message);
  }
}

function courierTriggerStatus() {
  try {
    return ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === "courierTick"; });
  } catch (error) { return false; }
}

function installCourierTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === "courierTick") ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger("courierTick").timeBased().everyHours(1).create();
  return { success: true, installed: true };
}

/* Steadfast can push status changes.  Apps Script cannot read request headers, so the secret travels in the callback URL
   (?action=courierWebhook&key=...).  Polling stays the main method - a missed push is caught by the next poll. */
function courierWebhook(body) {
  const expected = getSecret("STEADFAST_WEBHOOK_KEY");
  if (!expected || !constantTimeEquals(str(body.whKey), expected)) fail("Not allowed.", "auth");
  if (str(body.notification_type) !== "delivery_status") return { success: true, ignored: true };
  const raw = str(body.status);
  const ds = normStatus("steadfast", raw);
  const invoice = str(body.invoice);
  const cid = str(body.consignment_id);
  const row = T.orders.find(function (r) {
    return (invoice && r.orderId === invoice) || (cid && r.consignmentId === cid);
  });
  if (!row || courierIdOf(row.courier) !== "steadfast" || !ds) return { success: true, ignored: true };
  courierApplyStatus(row.orderId, ds, raw, "webhook");
  return { success: true };
}

/* the owner pressed "I told the customer" (or the order has no email, so they used WhatsApp) */
function orderMarkNotified(body) {
  requirePerm("orders.notify");
  const ids = listOf(body.orderIds && body.orderIds.length ? body.orderIds : [body.orderId]).map(str).filter(Boolean).slice(0, 100);
  let n = 0;
  ids.forEach(function (id) {
    const row = findOrderRow(id);
    if (!row) return;
    T.orders.update(row._row, { notifiedKey: notifyKeyOf(row) });
    addHistory(row.orderId, "Customer told", "", "", "Marked as told by " + (body.via || "hand"), false);
    n++;
  });
  return { success: true, marked: n };
}

/* =========================================================
   REPEAT RETURNERS  -  flag only; never blocks anyone by itself
========================================================= */
function flagRepeatReturner(phone, name) {
  phone = normalizePhone(phone);
  if (!phone) return;
  const limit = courierCfg().returnFlagAt;
  const bad = T.orders.filter(function (r) {
    if (boolOf(r.trashed, false) || normalizePhone(r.phone) !== phone) return false;
    if (r.status === "Returned") return true;
    return r.status !== "Delivered" && ["returned", "returning", "cancelled"].indexOf(r.courierStatus) !== -1;
  }).length;
  if (bad < limit) return;
  const label = "repeat returner (" + bad + " returned parcels)";
  const existing = T.customerFlags.findBy("phone", phone);
  if (existing && existing.autoFlag === label) return;
  const note = (existing && existing.note ? existing.note + "\n" : "") + todayStr() + ": auto-flagged - " + bad + " parcels came back";
  const record = { phone: phone, autoFlag: label, note: clip(note, 1000), updatedAt: nowStr() };
  if (existing) T.customerFlags.update(existing._row, record);
  else { record.name = clip(name, 80); T.customerFlags.append(record); }
  logActivity("customer.autoflag", phone, label);
  try {
    sendEmail({
      to: getSettings().notifyEmailTo, event: "repeat-returner", ref: phone,
      subject: "Repeat returner: " + (name || phone) + " (" + bad + " returned parcels)",
      text: "This customer has had " + bad + " parcels come back. They are flagged in Customers (not blocked). Phone: " + phone + "\nThink twice before shipping COD to them, or ask for advance payment."
    });
  } catch (error) { /* best effort */ }
}

/* =========================================================
   CUSTOMER TRACKING  (by tracking ID, or by name + phone)
========================================================= */
function courierLive(row) {
  const id = courierIdOf(row.courier);
  if (!id || !row.consignmentId || !CR[id] || !crReady(id)) return null;
  const cached = cacheGet("live:" + row.orderId);
  if (cached) return cached;
  let status = row.courierStatus;
  let raw = row.courierRaw;
  if (COURIER_FINAL.indexOf(status) === -1) {
    const t = crRun(id, "live " + row.orderId, function () { return CR[id].track(row); });
    if (t.ok) {
      const ds = normStatus(id, t.raw);
      if (ds && ds !== status) {
        try { courierApplyStatus(row.orderId, ds, t.raw, "customer view"); } catch (error) { console.error(error); }
        status = ds;
      }
      raw = t.raw || raw;
    }
  }
  const out = { name: courierNameOf(id), status: status, text: COURIER_TEXT[status] || "", raw: raw };
  cachePut("live:" + row.orderId, out, 300);
  return out;
}

function publicTrackView(row, keepToken) {
  const view = orderView(row);
  const safe = customerSafeOrder(view);
  const live = courierLive(row);
  if (live) safe.courier = { name: live.name, status: live.status, text: live.text };
  if (!keepToken) delete safe.token;
  return safe;
}

function trackFindPublic(body) {
  const q = squash(str(body.q || body.trackingId)).toUpperCase();
  const phone = normalizePhone(body.phone);
  const nameIn = squash(str(body.name)).toLowerCase();
  rateLimit("trackfind:all", 400, 600, "Too many attempts. Please wait a few minutes.");
  if (q) {
    rateLimit("trackfind:" + q, 15, 600, "Too many attempts. Please wait a few minutes.");
    const rows = T.orders.filter(function (r) {
      return !boolOf(r.trashed, false) && (str(r.orderId).toUpperCase() === q || str(r.trackingCode).toUpperCase() === q || str(r.consignmentId).toUpperCase() === q);
    });
    const row = rows[0];
    if (!row) fail("We could not find a parcel with that ID.", "not_found");
    const byOrderId = str(row.orderId).toUpperCase() === q && str(row.trackingCode).toUpperCase() !== q && str(row.consignmentId).toUpperCase() !== q;
    if (byOrderId) {
      const ok = phone && (phone === row.phone || phone === row.phone2 || (row.whatsapp && phone === row.whatsapp));
      if (!ok) fail("For an order number, please also enter the phone number you ordered with.", "need_phone");
    }
    return { success: true, orders: [publicTrackView(row, byOrderId)] };
  }
  if (phone && nameIn.length >= 2) {
    rateLimit("trackfind:p:" + phone, 12, 600, "Too many attempts. Please wait a few minutes.");
    const tokens = nameIn.split(" ").filter(function (t) { return t.length >= 2; });
    const rows = T.orders.filter(function (r) {
      if (boolOf(r.trashed, false)) return false;
      if (!(phone === r.phone || phone === r.phone2 || (r.whatsapp && phone === r.whatsapp))) return false;
      const theirs = squash(str(r.name)).toLowerCase();
      return tokens.some(function (t) { return theirs.indexOf(t) !== -1; });
    }).reverse().slice(0, 5);
    if (!rows.length) fail("We could not find an order with that name and phone.", "not_found");
    return { success: true, orders: rows.map(function (r) { return publicTrackView(r, true); }) };
  }
  fail("Enter your tracking ID, or your name and phone number.");
}

/* =========================================================
   BULK ORDERS  (rows come from the admin's paste / file / Facebook-text / table tools)
========================================================= */
function matchProduct(text, products) {
  const t = normText(text).trim();
  if (!t) return null;
  let best = null;
  products.forEach(function (p) {
    const id = normText(p.id).trim();
    const sku = normText(p.sku).trim();
    const name = normText(p.name).trim();
    let score = 0;
    if (t === id || (sku && t === sku)) score = 100;
    else if (t === name) score = 90;
    else if (name && (name.indexOf(t) !== -1 || t.indexOf(name) !== -1)) score = 50 + Math.min(40, Math.min(name.length, t.length));
    if (score && (!best || score > best.score)) best = { p: p, score: score };
  });
  return best ? best.p : null;
}

function bulkResolveItems(row, products) {
  const out = [];
  const errs = [];
  const warns = [];
  const wanted = Array.isArray(row.items) && row.items.length ? row.items : (row.product ? [{ text: row.product, qty: row.qty }] : []);
  wanted.forEach(function (w) {
    const qty = Math.max(1, Math.floor(num(w.qty, 1)));
    let p = w.id ? products.filter(function (x) { return x.id === str(w.id); })[0] : matchProduct(w.text || w.name || "", products);
    if (!p) { errs.push("Product not found: \"" + clip(w.text || w.name || w.id, 40) + "\""); return; }
    const line = { id: p.id, variantId: str(w.variantId), qty: qty };
    if (w.price !== undefined && w.price !== "" && w.price !== null) line.price = Math.max(0, taka(w.price));
    const variants = Array.isArray(p.variants) ? p.variants : [];
    if (variants.length && !line.variantId) {
      const wantText = normText(w.variant || w.text || "");
      const v = variants.filter(function (x) { return wantText.indexOf(normText(x.label).trim()) !== -1 && normText(x.label).trim().length > 0; })[0];
      if (v) line.variantId = v.id;
      else { errs.push("\"" + p.name + "\" needs an option (" + variants.map(function (x) { return x.label; }).join(", ") + ")"); return; }
    }
    line.name = p.name;
    out.push(line);
  });
  if (!out.length && !errs.length) errs.push("No product on this row");
  return { items: out, errors: errs, warnings: warns };
}

function bulkProducts() {
  return T.products.readAll().filter(function (r) { return r.status !== "deleted"; }).map(function (r) {
    return { id: r.id, name: r.name, sku: r.sku, price: r.price, stock: r.stock, variants: Array.isArray(r.variants) ? r.variants : [] };
  });
}

function bulkRowValidate(row, ctx) {
  const errors = [];
  const warnings = [];
  const phone = normalizePhone(row.phone);
  const phone2 = normalizePhone(row.phone2);
  if (squash(row.name).length < 2) errors.push("Name is missing");
  if (!isBdMobile(phone)) errors.push("Phone number does not look right");
  if (phone2 && !isBdMobile(phone2)) warnings.push("Second phone ignored (not valid)");
  if (squash(row.address).length < 5) errors.push("Address is too short");
  const it = bulkResolveItems(row, ctx.products);
  it.errors.forEach(function (e) { errors.push(e); });
  const district = clip(row.district, 40) || detectDistrict(row.address, row.area);
  if (!district) warnings.push("District not detected - pick one so the courier area can be matched");
  if (phone) {
    if (ctx.seen[phone]) warnings.push("Same phone appears again in this batch (row " + ctx.seen[phone] + ")");
    ctx.seen[phone] = ctx.index + 1;
    const dup = ctx.orders.filter(function (r) { return !boolOf(r.trashed, false) && normalizePhone(r.phone) === phone && daysSince(r.timestamp) < 3; })[0];
    if (dup) warnings.push("This phone already ordered " + dup.orderId + " in the last 3 days");
  }
  let sub = 0;
  it.items.forEach(function (l) {
    const p = ctx.products.filter(function (x) { return x.id === l.id; })[0];
    const unit = l.price !== undefined ? l.price : (p ? num(p.price, 0) : 0);
    sub += unit * l.qty;
    if (p && !l.variantId && !p.variants.length && num(p.stock, 0) < l.qty) warnings.push("Only " + num(p.stock, 0) + " in stock for \"" + p.name + "\"");
  });
  return { errors: errors, warnings: warnings, phone: phone, phone2: phone2, district: district, items: it.items, subtotal: sub };
}

function bulkCheck(body) {
  requirePerm("orders.bulk");
  const rows = listOf(body.rows).slice(0, 40);
  const ctx = { products: bulkProducts(), orders: T.orders.readAll(), seen: {}, index: 0, stats: null };
  ctx.stats = districtStats(ctx.orders);
  const started = new Date().getTime();
  const doFraud = boolOf(body.fraud, false) && fraudCouriers().length > 0;
  const out = rows.map(function (row, i) {
    ctx.index = i;
    const v = bulkRowValidate(row, ctx);
    const res = { i: i, ok: !v.errors.length, errors: v.errors, warnings: v.warnings, phone: v.phone, phone2: v.phone2, district: v.district, items: v.items, subtotal: v.subtotal };
    if (v.phone) {
      if (doFraud && new Date().getTime() - started < 150000) {
        try { fraudLookup(v.phone, { budgetMs: 20000 }); } catch (error) { console.error(error); }
      }
      const r = riskCompute({ orderId: "", phone: v.phone, address: row.address }, ctx.orders);
      res.risk = { level: r.level, score: r.score, notes: r.notes.slice(0, 4), sources: riskSourcesView(v.phone).map(function (s) { return { name: s.name, state: s.state, delivered: s.deliveredCount, cancelled: s.cancelledCount, note: s.note }; }) };
    }
    const requested = courierIdOf(row.courier);
    const pseudo = { orderId: "", address: row.address, area: row.area, district: v.district, courierPref: requested };
    const p = pickCourier(pseudo, ctx);
    res.courier = p.courier;
    res.courierName = courierNameOf(p.courier);
    res.courierReason = p.reason;
    return res;
  });
  return { success: true, rows: out, couriers: crActive().map(function (id) { return { id: id, name: courierNameOf(id) }; }), products: boolOf(body.withProducts, false) ? ctx.products : undefined };
}

function bulkLog(batchId, by, i, entry) {
  try {
    T.bulkOrders.append({
      batchId: batchId, time: nowStr(), by: by, orderId: entry.orderId || "", name: clip(entry.name, 60), phone: entry.phone || "",
      courier: entry.courier ? courierNameOf(entry.courier) : "", result: entry.result, detail: clip(entry.detail, 400)
    });
    if (T.bulkOrders.open().getLastRow() > BULK_LOG_KEEP + 200) T.bulkOrders.trimTo(BULK_LOG_KEEP);
  } catch (error) { /* log is optional */ }
}

/* body: { batchId, rows:[...], book: bool, courier: "auto"|id, confirmRisk, keepStatus, notify } */
function bulkCreate(body) {
  requirePerm("orders.bulk");
  const rows = listOf(body.rows).slice(0, 15);
  if (!rows.length) fail("Nothing to create.");
  const batchId = clip(body.batchId, 40) || ("B" + new Date().getTime());
  const by = (typeof currentActorName === "function" ? currentActorName() : "") || "admin";
  const book = boolOf(body.book, false);
  const started = new Date().getTime();
  const ctx = { products: bulkProducts(), orders: T.orders.readAll(), seen: {}, index: 0, rows: null };
  ctx.rows = ctx.orders;
  const results = [];
  rows.forEach(function (row, i) {
    const index = num(row.n, i);
    if (new Date().getTime() - started > 250000) { results.push({ i: i, ok: false, skipped: true, error: "Stopped for time - send this row again" }); return; }
    try {
      ctx.index = i;
      const v = bulkRowValidate(row, { products: ctx.products, orders: ctx.orders, seen: {}, index: i });
      if (v.errors.length) throw new Error(v.errors.join("; "));
      const choice = courierIdOf(row.courier) || courierIdOf(body.courier);
      const input = {
        customer: { name: row.name, phone: v.phone, phone2: v.phone2, email: row.email || "", address: row.address, area: row.area || "", whatsapp: "" },
        items: v.items.map(function (l) { return { id: l.id, variantId: l.variantId, qty: l.qty, price: l.price }; }),
        delivery: "Home Delivery", payment: "Cash on Delivery", note: clip(row.note, 600), clientRef: batchId + "-" + index,
        district: v.district, courierPref: choice, courierNote: row.courierNote || "", weightKg: row.weightKg,
        codAmount: row.cod === undefined || row.cod === "" ? undefined : row.cod,
        source: "bulk", paymentStatus: boolOf(row.paid, false) ? "Paid" : undefined
      };
      const res = createOrder(input, { admin: true, skipStock: boolOf(body.skipStock, false) });
      const orderId = res.order.orderId;
      if (!res.duplicate) {
        try { if (courierCfg().fraudAtOrder && fraudCouriers().length) fraudLookup(v.phone, { budgetMs: 6000 }); riskAssess(orderId); } catch (error) { console.error(error); }
        sendLowStockAlert(res.lowAlerts);
      }
      const entry = { i: i, ok: true, orderId: orderId, duplicate: !!res.duplicate, warnings: v.warnings };
      if (book && !res.duplicate) {
        try {
          const b = courierBookOne(findOrderRow(orderId), { courier: choice, ctx: ctx, confirmRisk: boolOf(body.confirmRisk, false), keepStatus: boolOf(body.keepStatus, false), notify: boolOf(body.notify, true) });
          entry.booked = true; entry.courier = b.courier; entry.courierName = courierNameOf(b.courier); entry.tracking = b.order.trackingCode; entry.reason = b.reason;
        } catch (error) {
          entry.booked = false; entry.bookError = error && error.message ? error.message : String(error);
        }
      }
      results.push(entry);
      if (!entry.duplicate) bulkLog(batchId, by, i, { orderId: orderId, name: row.name, phone: v.phone, courier: entry.courier, result: (entry.booked ? "created + booked" : (book ? "created, NOT booked" : "created")), detail: entry.bookError || entry.reason || "" });
    } catch (error) {
      const msg = error && error.message ? error.message : String(error);
      results.push({ i: i, ok: false, error: msg });
      bulkLog(batchId, by, i, { orderId: "", name: row.name, phone: normalizePhone(row.phone), courier: "", result: "failed", detail: msg });
    }
  });
  markBizDirty();
  return { success: true, batchId: batchId, results: results, created: results.filter(function (r) { return r.ok; }).length };
}

/* =========================================================
   COURIER AREAS  (let the owner fix a wrongly matched / unmatched area)
========================================================= */
function courierAreasAdmin(body) {
  requirePerm("orders.courier");
  const id = courierIdOf(body.courier);
  const view = body.orderId ? orderView(findOrderRow(body.orderId) || fail("Order not found.", "not_found")) : null;
  if (body.op === "list") {
    const district = canonDistrict(body.district || (view && (view.district || detectDistrict(view.address, view.area))) || "");
    if (id === "redx") {
      if (!crReady("redx")) fail("Save the RedX settings first.");
      return { success: true, areas: redxAreas(district).map(function (a) { return { id: a.id, name: a.name }; }), district: district };
    }
    if (id === "pathao") {
      if (!crReady("pathao")) fail("Save the Pathao settings first.");
      const city = pathaoCities().filter(function (c) { return sameDistrict(c.name, district); })[0];
      if (!city) return { success: true, areas: [], district: district, note: "No Pathao city matched \"" + district + "\"" };
      const zones = pathaoZones(city.id, city.name);
      return { success: true, areas: zones.map(function (z) { return { id: z.id, name: z.name, kind: "zone", cityId: city.id }; }), district: district, cityId: city.id };
    }
    fail("Area lists are available for Pathao and RedX.");
  }
  if (body.op === "save") {
    if (!view) fail("Order not found.", "not_found");
    const row = findOrderRow(view.orderId);
    const cur = row.courierArea && typeof row.courierArea === "object" ? row.courierArea : {};
    if (id === "redx") cur.redx = { id: str(body.areaId), name: clip(body.areaName, 80), district: str(body.district) };
    else if (id === "pathao") cur.pathao = Object.assign({}, cur.pathao || {}, { city: str(body.cityId), zone: str(body.areaId), zoneName: clip(body.areaName, 80), area: "" });
    else fail("Unsupported courier.");
    T.orders.update(row._row, { courierArea: cur, updatedAt: nowStr() });
    return { success: true, order: orderView(findOrderRow(view.orderId)) };
  }
  fail("Unknown action.");
}

/* =========================================================
   COURIER DESK  -  attention list, RTO report, COD reconciliation, daily digest
========================================================= */
function slimParcel(r) {
  const view = orderView(r);
  return {
    orderId: r.orderId, name: r.name, phone: r.phone, phone2: r.phone2, email: r.email, district: view.district || detectDistrict(r.address, r.area),
    courier: courierIdOf(r.courier), courierName: courierNameOf(r.courier), trackingCode: r.trackingCode, courierStatus: r.courierStatus, courierText: view.courierStatusText,
    courierRaw: r.courierRaw, status: r.status, bookedAt: r.courierBookedAt, days: r.courierBookedAt ? Math.floor(daysSince(r.courierBookedAt)) : 0,
    total: r.total, cod: crCod(view), needsNotify: view.needsNotify, whatsapp: whatsappLinkFor(view)
  };
}

function attentionList(days) {
  const rows = T.orders.readAll().filter(function (r) { return !boolOf(r.trashed, false); });
  const out = [];
  rows.forEach(function (r) {
    const reasons = [];
    const id = courierIdOf(r.courier);
    const final = ["Delivered", "Cancelled", "Returned"].indexOf(r.status || "New") !== -1;
    if (id && r.courierBookedAt && !final) {
      if (r.courierStatus === "hold") reasons.push("On hold with the courier");
      if (r.courierStatus === "returning") reasons.push("Parcel is returning to you");
      if (r.courierStatus === "exceptional") reasons.push("Courier says lost or damaged");
      if (r.courierStatus === "returned") reasons.push("Parcel came back - close the order");
      if (r.courierStatus === "cancelled") reasons.push("Courier cancelled it");
      if (reasons.length === 0 && COURIER_FINAL.indexOf(r.courierStatus) === -1 && daysSince(r.courierBookedAt) > days) {
        reasons.push("No delivery after " + Math.floor(daysSince(r.courierBookedAt)) + " days");
      }
    }
    if (needsNotifyOf(r)) reasons.push("Customer has not been told the latest update" + (r.email ? " (email failed or off)" : " (no email)"));
    if (reasons.length) out.push(Object.assign(slimParcel(r), { reasons: reasons }));
  });
  out.sort(function (a, b) { return b.days - a.days; });
  return out;
}

function attentionCount() {
  try { return attentionList(courierCfg().digestDays).length; } catch (error) { return 0; }
}

function courierDesk(body) {
  requirePerm("orders.view");
  const days = courierCfg().digestDays;
  const list = attentionList(days);
  return { success: true, attention: list.slice(0, 300), days: days, total: list.length };
}

function inRange(text, from, to) {
  const d = dayOf(text);
  return (!from || d >= from) && (!to || d <= to);
}

/* delivered vs returned, per courier and per district */
function courierReport(body) {
  requirePerm("orders.view");
  const from = str(body && body.from);
  const to = str(body && body.to);
  const byCourier = {};
  const byDistrict = {};
  T.orders.readAll().forEach(function (r) {
    const id = courierIdOf(r.courier);
    if (!id || boolOf(r.trashed, false) || !r.courierBookedAt || !inRange(r.courierBookedAt, from, to)) return;
    const o = parcelOutcome(r);
    const d = canonDistrict(r.district || detectDistrict(r.address, r.area)) || "(unknown)";
    [[byCourier, id], [byDistrict, d + "|" + id]].forEach(function (pair) {
      const m = pair[0];
      const k = pair[1];
      m[k] = m[k] || { booked: 0, delivered: 0, returned: 0, open: 0, codTotal: 0 };
      m[k].booked++;
      if (o === "good") m[k].delivered++; else if (o === "bad") m[k].returned++; else m[k].open++;
      m[k].codTotal += o === "good" ? crCod(orderView(r)) : 0;
    });
  });
  const rate = function (m) {
    const done = m.delivered + m.returned;
    return done ? Math.round(m.returned * 1000 / done) / 10 : null;
  };
  return {
    success: true,
    byCourier: Object.keys(byCourier).map(function (k) { return Object.assign({ courier: k, name: courierNameOf(k), returnRate: rate(byCourier[k]) }, byCourier[k]); }),
    byDistrict: Object.keys(byDistrict).map(function (k) {
      const p = k.split("|");
      return Object.assign({ district: p[0], courier: p[1], name: courierNameOf(p[1]), returnRate: rate(byDistrict[k]) }, byDistrict[k]);
    }).sort(function (a, b) { return b.booked - a.booked; })
  };
}

/* COD the couriers collected for you vs. what they have paid out */
function courierCod(body) {
  requirePerm("orders.view");
  const from = str(body && body.from);
  const to = str(body && body.to);
  const per = {};
  const owed = [];
  T.orders.readAll().forEach(function (r) {
    const id = courierIdOf(r.courier);
    if (!id || boolOf(r.trashed, false) || !(r.courierStatus === "delivered" || r.courierStatus === "partial_delivered" || r.status === "Delivered")) return;
    if (!inRange(r.updatedAt || r.timestamp, from, to) && (from || to)) return;
    const view = orderView(r);
    const cod = crCod(view);
    if (cod <= 0) return;
    const fee = num(r.courierFee, 0);
    per[id] = per[id] || { courier: id, name: courierNameOf(id), collected: 0, paid: 0, fees: 0, parcels: 0, unpaidParcels: 0 };
    per[id].collected += cod; per[id].fees += fee; per[id].parcels++;
    if (r.courierPaidAt) per[id].paid += cod;
    else { per[id].unpaidParcels++; owed.push({ orderId: r.orderId, name: r.name, courier: id, courierName: courierNameOf(id), trackingCode: r.trackingCode, cod: cod, days: Math.floor(daysSince(r.updatedAt || r.timestamp)) }); }
  });
  return {
    success: true,
    couriers: Object.keys(per).map(function (k) { const p = per[k]; return Object.assign(p, { outstanding: p.collected - p.paid }); }),
    unpaid: owed.sort(function (a, b) { return b.days - a.days; }).slice(0, 400)
  };
}

function courierMarkPaid(body) {
  requirePerm("orders.courier");
  const ids = listOf(body.orderIds).map(str).filter(Boolean).slice(0, 300);
  if (!ids.length) fail("Select at least one order.");
  const undo = boolOf(body.undo, false);
  const ref = clip(body.ref, 60);
  let n = 0;
  withLock(function () {
    ids.forEach(function (id) {
      const row = findOrderRow(id);
      if (!row) return;
      T.orders.update(row._row, undo ? { courierPaidAt: "", courierPaidRef: "" } : { courierPaidAt: nowStr(), courierPaidRef: ref });
      n++;
    });
  });
  logActivity("courier.cod", String(n) + " orders", undo ? "unpaid" : "paid " + ref);
  return { success: true, changed: n };
}

function courierDigestText(list, days) {
  const lines = [];
  list.slice(0, 40).forEach(function (p) {
    lines.push("- " + p.orderId + " | " + p.name + " " + p.phone + " | " + (p.courierName || "no courier") + (p.trackingCode ? " " + p.trackingCode : "") + " | " + p.reasons.join("; "));
  });
  return lines.join("\n") + (list.length > 40 ? "\n...and " + (list.length - 40) + " more (see Admin > Courier desk)" : "");
}

function courierDigestRun(force) {
  const cfg = courierCfg();
  const list = attentionList(cfg.digestDays);
  setProp("COURIER_DIGEST_DAY", todayStr());
  if (!list.length) return { sent: false, count: 0 };
  const settings = getSettings();
  if (!settings.notifyEmailTo) return { sent: false, count: list.length, error: "No admin email set" };
  const res = sendEmail({
    to: settings.notifyEmailTo, event: "courier-digest", ref: todayStr(),
    subject: "[" + settings.storeName + "] " + list.length + " parcel(s) need attention",
    text: "Problem parcels (on hold, returning, lost, stuck over " + cfg.digestDays + " days, or customer not told):\n\n" + courierDigestText(list, cfg.digestDays) + "\n\nOpen Admin > Courier desk to fix them."
  });
  return { sent: !!res.ok, count: list.length };
}

function courierDigestMaybe() {
  if (!courierCfg().digest || getProp("COURIER_DIGEST_DAY") === todayStr()) return;
  const hour = num(String(nowStr()).slice(11, 13), 0);
  if (hour < 9) return;
  courierDigestRun(false);
}

/* =========================================================
   LANDING PAGES  -  /lp/<slug>, one product, one order form.
   Orders go through the normal placeOrder, so stock, coupons,
   risk and notifications all work exactly as at checkout.
========================================================= */
const LANDING_SLUG = /^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$/;

function landingView(r) {
  return {
    slug: r.slug, title: r.title, active: boolOf(r.active, true), productId: r.productId, headline: r.headline,
    subline: r.subline, bullets: str(r.bullets).split("\n").map(function (x) { return x.trim(); }).filter(Boolean),
    image: r.image, ctaText: r.ctaText, coupon: r.coupon, createdAt: r.createdAt, updatedAt: r.updatedAt
  };
}

function landingPublic(slug) {
  const key = str(slug).toLowerCase();
  if (!LANDING_SLUG.test(key)) fail("Page not found.", "not_found");
  const row = T.landingPages.findBy("slug", key);
  if (!row || !boolOf(row.active, true)) fail("Page not found.", "not_found");
  const product = publicCatalog().products.filter(function (p) { return p.id === row.productId; })[0];
  if (!product) fail("This offer is not available right now.", "not_found");
  const page = landingView(row);
  delete page.createdAt; delete page.updatedAt; delete page.active;
  return { success: true, page: page, product: product };
}

function landingAdminList() {
  requirePerm("banners.manage");
  const names = {};
  allProducts().forEach(function (p) { names[p.id] = p.name; });
  return {
    success: true,
    pages: T.landingPages.readAll(true).map(function (r) {
      return Object.assign(landingView(r), { productName: names[r.productId] || "(product missing)" });
    }).reverse()
  };
}

function landingSave(body) {
  requirePerm("banners.manage");
  const slug = str(body.slug).toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  if (!LANDING_SLUG.test(slug)) fail("The page address must be 3-60 letters, numbers or dashes.");
  const productId = str(body.productId);
  if (!findProductRow(productId)) fail("Choose a product that exists.");
  const coupon = str(body.coupon).toUpperCase();
  if (coupon && !findCoupon(coupon)) fail("That coupon code does not exist. Create it under Coupons first, or leave this empty.");
  const image = str(body.image);
  if (image && !isHttpUrl(image) && image.charAt(0) !== "/") fail("The image must be a web link.");
  const rec = {
    slug: slug, title: clip(body.title, 100) || slug, active: boolOf(body.active, true), productId: productId,
    headline: clip(body.headline, 160), subline: clip(body.subline, 300),
    bullets: str(body.bullets).split("\n").map(function (x) { return clip(x, 120); }).filter(Boolean).slice(0, 8).join("\n"),
    image: image, ctaText: clip(body.ctaText, 40) || "Order now", coupon: coupon, updatedAt: nowStr()
  };
  const existing = T.landingPages.findBy("slug", slug);
  const original = str(body.originalSlug).toLowerCase();
  if (existing && original !== slug) fail("A page with this address already exists.");
  if (existing) T.landingPages.update(existing._row, rec);
  else {
    rec.createdAt = nowStr();
    T.landingPages.append(rec);
    if (original && original !== slug) {
      const old = T.landingPages.findBy("slug", original);
      if (old) T.landingPages.remove(old._row);
    }
  }
  logActivity("landing.save", slug, "");
  return { success: true, slug: slug };
}

function landingDelete(body) {
  requirePerm("banners.manage");
  const row = T.landingPages.findBy("slug", str(body.slug).toLowerCase());
  if (!row) fail("Page not found.", "not_found");
  T.landingPages.remove(row._row);
  logActivity("landing.delete", row.slug, "");
  return { success: true };
}
