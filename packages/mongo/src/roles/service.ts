// MongoDB native enforcement (spec §10): restricted user generation.
// All interpolated names go through JSON.stringify — a quote/newline in a name can no
// longer escape the string literal and inject mongosh code into an admin-run script.
export function generateMongoReadOnlyUser(worker: string, dbName: string): string {
  return `// Run in mongosh as admin:
db = db.getSiblingDB(${JSON.stringify(dbName)});
db.createUser({
  user: ${JSON.stringify(worker)},
  pwd: "CHANGE_ME",
  roles: [{ role: "read", db: ${JSON.stringify(dbName)} }]
});
// Read-only: writes by this user fail at the server even if QueryDeck policy bugs.`;
}

export function generateMongoWriteUser(worker: string, dbName: string): string {
  return `// Run in mongosh as admin:
db = db.getSiblingDB(${JSON.stringify(dbName)});
db.createUser({
  user: ${JSON.stringify(worker)},
  pwd: "CHANGE_ME",
  roles: [{ role: "readWrite", db: ${JSON.stringify(dbName)} }]
});`;
}
