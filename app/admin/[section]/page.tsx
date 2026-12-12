import { notFound } from "next/navigation";
import { AdminWorkspace } from "@/components/admin/admin-workspace";
import type { AdminSection } from "@/components/admin/admin-data";

const sections: AdminSection[] = [
  "hotels",
  "rooms",
  "reservations",
  "customers",
  "departments",
  "employees",
  "payroll",
  "holidays",
  "leave",
  "attendance",
  "letters",
  "my-attendance",
  "my-leave",
  "my-letters",
  "my-payslips",
  "housekeeping",
  "guest-requests",
  "roles",
  "payments",
  "offers",
  "reviews",
  "restaurants",
  "restaurant-dining",
  "restaurant-front-desk",
  "restaurant-orders",
  "restaurant-payments",
  "reports",
  "notifications",
  "audit",
  "settings",
  "profile",
];

export function generateStaticParams() {
  return sections.map((section) => ({ section }));
}

export default async function AdminSectionPage({ params }: { params: Promise<{ section: string }> }) {
  const { section } = await params;
  if (!sections.includes(section as AdminSection)) notFound();
  return <AdminWorkspace section={section as AdminSection} />;
}

