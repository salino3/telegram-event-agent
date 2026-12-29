import { queryReadOnly } from "../db.js";

async function fetchDbSchema(): Promise<string> {
  try {
    const columnsRes = await queryReadOnly(`
      SELECT c.table_name, c.column_name, c.data_type
      FROM information_schema.columns c
      JOIN information_schema.column_privileges p
        ON p.table_schema = c.table_schema
       AND p.table_name = c.table_name
       AND p.column_name = c.column_name
       AND p.grantee = current_user
       AND p.privilege_type = 'SELECT'
      WHERE c.table_schema = 'public'
      ORDER BY c.table_name, c.ordinal_position;
    `);

    const fkRes = await queryReadOnly(`
      SELECT
        kcu.table_name AS source_table,
        kcu.column_name AS source_column,
        ccu.table_name AS target_table,
        ccu.column_name AS target_column
      FROM information_schema.table_constraints AS tc
      JOIN information_schema.key_column_usage AS kcu
        ON tc.constraint_name = kcu.constraint_name
        AND tc.table_schema = kcu.table_schema
      JOIN information_schema.constraint_column_usage AS ccu
        ON ccu.constraint_name = tc.constraint_name
        AND ccu.table_schema = tc.table_schema
      WHERE tc.constraint_type = 'FOREIGN KEY' AND tc.table_schema = 'public';
    `);

    const schemaMap: Record<string, string[]> = {};
    for (const row of columnsRes.rows) {
      if (!schemaMap[row.table_name]) {
        schemaMap[row.table_name] = [];
      }
      schemaMap[row.table_name].push(`${row.column_name} (${row.data_type})`);
    }

    const tablesText = Object.entries(schemaMap)
      .map(([table, cols]) => `Table ${table}: ${cols.join(", ")}`)
      .join("\n");

    const allowed = new Set(
      columnsRes.rows.map((r) => `${r.table_name}.${r.column_name}`),
    );
    const fkText = fkRes.rows
      .filter(
        (fk) =>
          allowed.has(`${fk.source_table}.${fk.source_column}`) &&
          allowed.has(`${fk.target_table}.${fk.target_column}`),
      )
      .map(
        (fk) =>
          `- ${fk.source_table}.${fk.source_column} -> ${fk.target_table}.${fk.target_column}`,
      )
      .join("\n");

    return `TABLES:\n${tablesText}\n\nRELATIONSHIPS:\n${fkText}`;
  } catch (error) {
    console.error("❌ Failed to fetch DB schema:", error);
    return "";
  }
}

// ⚡ Top-level await executes ONCE when Node.js imports this file
export const cachedDbSchema = await fetchDbSchema();
