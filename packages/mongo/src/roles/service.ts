// MongoDB native enforcement (spec §10): restricted user generation.
export function generateMongoReadOnlyUser(worker: string, dbName: string): string {
  return `// Run in mongosh as admin:
db = db.getSiblingDB("${dbName}");
db.createUser({
  user: "${worker}",
  pwd: "CHANGE_ME",
  roles: [{ role: "read", db: "${dbName}" }]
});
// Read-only: writes by this user fail at the server even if DBHub policy bugs.`;
}

export function generateMongoWriteUser(worker: string, dbName: string): string {
  return `// Run in mongosh as admin:
db = db.getSiblingDB("${dbName}");
db.createUser({
  user: "${worker}",
  pwd: "CHANGE_ME",
  roles: [{ role: "readWrite", db: "${dbName}" }]
});`;
}
