import { EmployeeRepository } from "../../employee/repositories/employee.repository.js";

const repository = new EmployeeRepository();

export async function requireEmployee(id: string) {
  const employee = await repository.findById(id.trim());
  if (!employee || !employee.isActive) throw new Error("Employee not found");
}
