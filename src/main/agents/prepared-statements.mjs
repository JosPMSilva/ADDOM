// Agent events are projected and read many times a second while helpers stream. Compiling the same
// SQL on every event costs more than running it, so each database keeps its compiled statements and
// hands the same one back for the same SQL. A reopened database is a new object with its own set.
const statementsByDb = new WeakMap()

export function prepared(db, sql) {
  let statements = statementsByDb.get(db)
  if (!statements) {
    statements = new Map()
    statementsByDb.set(db, statements)
  }
  let statement = statements.get(sql)
  if (!statement) {
    statement = db.prepare(sql)
    statements.set(sql, statement)
  }
  return statement
}
