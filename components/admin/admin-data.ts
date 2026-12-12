import type { AdminReview, AdminRoom } from "@/lib/api-client";

export type AdminSection =
  | "dashboard"
  | "hotels"
  | "rooms"
  | "reservations"
  | "customers"
  | "departments"
  | "employees"
  | "payroll"
  | "holidays"
  | "leave"
  | "attendance"
  | "letters"
  | "my-attendance"
  | "my-leave"
  | "my-letters"
  | "my-payslips"
  | "housekeeping"
  | "guest-requests"
  | "roles"
  | "payments"
  | "offers"
  | "reviews"
  | "restaurants"
  | "restaurant-dining"
  | "restaurant-front-desk"
  | "restaurant-orders"
  | "restaurant-payments"
  | "reports"
  | "notifications"
  | "audit"
  | "settings"
  | "profile";

export type AdminRecord = {
  id: string;
  image?: string;
  room?: AdminRoom;
  roomInventory?: { booked: number; available: number; total: number };
  review?: AdminReview;
  name: string;
  detail: string;
  status: string;
  value: string;
  date: string;
};

export const adminNavigation: { id: AdminSection; label: string; group?: string }[] = [
  { id: "dashboard", label: "Dashboard", group: "WORKSPACE" },
  { id: "hotels", label: "Hotels" },
  { id: "rooms", label: "Rooms" },
  { id: "reservations", label: "Reservations" },
  { id: "customers", label: "Customers" },
  { id: "departments", label: "Departments" },
  { id: "employees", label: "Employees", group: "HR" },
  { id: "payroll", label: "Employee payroll", group: "HR" },
  { id: "holidays", label: "Holiday list", group: "HR" },
  { id: "leave", label: "Leave management", group: "HR" },
  { id: "attendance", label: "Attendance management", group: "HR" },
  { id: "letters", label: "Employee letters", group: "HR" },
  { id: "my-attendance", label: "Mark attendance", group: "EMPLOYEE" },
  { id: "my-leave", label: "Leave requests", group: "EMPLOYEE" },
  { id: "my-letters", label: "My letters", group: "EMPLOYEE" },
  { id: "my-payslips", label: "My payslips", group: "EMPLOYEE" },
  { id: "housekeeping", label: "Housekeeping" },
  { id: "guest-requests", label: "Guest requests" },
  { id: "roles", label: "Roles & Permissions (RBAC)" },
  { id: "payments", label: "Payments" },
  { id: "offers", label: "Offers" },
  { id: "reviews", label: "Reviews" },
  { id: "restaurants", label: "Restaurants", group: "RESTAURANTS" },
  { id: "restaurant-dining", label: "Table setup", group: "RESTAURANTS" },
  { id: "restaurant-front-desk", label: "Front desk", group: "RESTAURANTS" },
  { id: "restaurant-orders", label: "Food orders", group: "RESTAURANTS" },
  { id: "restaurant-payments", label: "Food order payments", group: "RESTAURANTS" },
  { id: "reports", label: "Reports", group: "INSIGHTS" },
  { id: "notifications", label: "Notifications", group: "SYSTEM" },
  { id: "audit", label: "Audit log" },
  { id: "settings", label: "Settings" },
  { id: "profile", label: "My Profile" },
];

export const sectionTitles: Record<AdminSection, { title: string; subtitle: string; action: string }> = {
  dashboard: { title: "Dashboard", subtitle: "A clear view of your connected property data.", action: "View reports" },
  hotels: { title: "Hotels", subtitle: "Properties stored in the hotel catalog.", action: "Add property" },
  rooms: { title: "Rooms", subtitle: "Room types and inventory stored in the room catalog.", action: "Add room" },
  reservations: { title: "Reservations", subtitle: "Bookings recorded by the reservation service.", action: "New reservation" },
  customers: { title: "Customers", subtitle: "Customer records from the user service.", action: "Add customer" },
  departments: { title: "Departments", subtitle: "Portfolio-wide department master data shared by every property.", action: "Add department" },
  employees: { title: "Employees", subtitle: "Employee records stored in the employee service.", action: "Add employee" },
  payroll: { title: "Employee payroll", subtitle: "Monthly payroll generated from employee salary records.", action: "Generate payroll" },
  holidays: { title: "Holiday list", subtitle: "Manage property and portfolio-wide holidays.", action: "Add holiday" },
  leave: { title: "Leave management", subtitle: "Review leave requests and track approval decisions.", action: "Review requests" },
  attendance: { title: "Attendance management", subtitle: "Record daily attendance and working hours for employees.", action: "Mark attendance" },
  letters: { title: "Employee letters", subtitle: "Issue and publish employee offer, appointment, relieving, and experience letters.", action: "Issue letter" },
  "my-attendance": { title: "My attendance", subtitle: "Check in and out, and review your attendance history.", action: "Mark attendance" },
  "my-leave": { title: "My leave requests", subtitle: "Apply for leave and track your HR approval.", action: "Request leave" },
  "my-letters": { title: "My letters", subtitle: "View and print letters published by Human Resources.", action: "View letters" },
  "my-payslips": { title: "My payslips", subtitle: "View and print payslips for completed payrolls.", action: "View payslips" },
  housekeeping: { title: "Housekeeping", subtitle: "Tasks stored by the housekeeping service.", action: "Create task" },
  "guest-requests": { title: "Guest service requests", subtitle: "Requests submitted by guests for their active stays.", action: "Review requests" },
  roles: { title: "Roles & permissions", subtitle: "Role records require a persistent RBAC service.", action: "Create role" },
  payments: { title: "Payments", subtitle: "Payments are recorded through the checkout workflow.", action: "View payments" },
  offers: { title: "Offers", subtitle: "Offers stored in the hotel catalog.", action: "Create offer" },
  reviews: { title: "Reviews", subtitle: "Guest reviews stored by the review service.", action: "View feedback" },
  restaurants: { title: "Restaurants", subtitle: "Manage hotel restaurant profiles, menus, prices, and customer reviews.", action: "Add restaurant" },
  "restaurant-dining": { title: "Restaurant table setup", subtitle: "Create tables and arrange the restaurant floor plan.", action: "Manage tables" },
  "restaurant-front-desk": { title: "Restaurant front desk", subtitle: "Find bookings, manage walk-ins, scan guest passes, record check-in and checkout, and process guest orders.", action: "Manage reservations" },
  "restaurant-orders": { title: "Restaurant orders", subtitle: "Receive and process guest orders for your assigned restaurant.", action: "Refresh orders" },
  "restaurant-payments": { title: "Restaurant order payments", subtitle: "Review payments made for food orders at your assigned restaurant.", action: "Refresh payments" },
  reports: { title: "Reports", subtitle: "Reports are calculated from stored reservations and payments.", action: "Export report" },
  notifications: { title: "Notifications", subtitle: "Notifications generated by service events.", action: "View notifications" },
  audit: { title: "Audit log", subtitle: "Audit events recorded by connected services.", action: "View audit log" },
  settings: { title: "Settings", subtitle: "Workspace settings are not connected to persistent storage.", action: "Save changes" },
  profile: { title: "Admin Profile", subtitle: "Manage your administrator credentials, personal details, and account security.", action: "Edit profile" },
};

export const sectionTabs: Partial<Record<AdminSection, string[]>> = {
  reservations: ["All bookings", "Arrivals today", "In-house", "Departures", "Pending approval"],
  rooms: ["All rooms", "Available", "Occupied", "Needs attention"],
  customers: ["All customers", "Returning", "VIP", "New this month"],
  payments: ["All payments", "Settled", "Pending", "Refunds"],
  reviews: ["All reviews", "Needs reply", "Published", "Flagged"],
};
