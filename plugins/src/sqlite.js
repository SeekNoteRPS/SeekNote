import { DatabaseSync } from 'node:sqlite';

// Bridge the existing store's SQLite OO API to a file-backed Node database.
export function openSqlite(path) {
  const database = new DatabaseSync(path, { timeout: 5000 });
  function select(sql, parameters, arrays) {
    const statement = database.prepare(sql);
    if (arrays) statement.setReturnArrays(true);
    return statement.all(...parameters);
  }
  return {
    exec(input) {
      if (typeof input === 'string') database.exec(input);
      else database.prepare(input.sql).run(...input.bind);
    },
    prepare(sql) {
      const statement = database.prepare(sql);
      let parameters;
      return {
        bind(values) { parameters = values; return this; },
        stepReset() { statement.run(...parameters); parameters = undefined; },
        finalize() {},
      };
    },
    selectArrays: (sql, values = []) => select(sql, values, true),
    selectObject: (sql, values = []) => database.prepare(sql).get(...values),
    selectObjects: (sql, values = []) => select(sql, values, false),
    selectValue: (sql, values = []) => select(sql, values, true)[0]?.[0],
    selectValues: (sql, values = []) => select(sql, values, true).map(([value]) => value),
    close: () => database.close(),
  };
}
