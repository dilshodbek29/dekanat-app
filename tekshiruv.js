require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

async function main() {
  const result = await pool.query(`
    INSERT INTO iqtidorli_talabalar_takliflar
      (tadbir_id, student_id, tavsiya_turi, tavsiya_izohi)
    SELECT
      e.id,
      u.id,
      'fakultet',
      'Tadbirga mos fakultet yoki guruh yo‘nalishi'
    FROM iqtidorli_talabalar_tadbirlar e
    JOIN users u ON u.role = 'student' AND u.status = TRUE
    JOIN student_info si ON si.user_id = u.id
    JOIN guruhlar g ON g.nomi = si.guruh
    WHERE e.id = 1
      AND u.id = 2
      AND (
        g.fakultet_id = ANY(e.fakultet_ids)
        OR lower(si.guruh) = ANY(e.guruh_kodlari)
      )
    ON CONFLICT (tadbir_id, student_id) DO NOTHING
    RETURNING *
  `);

  console.log('Yaratilgan takliflar:', result.rowCount);
  console.table(result.rows);
}

main()
  .catch(console.error)
  .finally(() => pool.end());