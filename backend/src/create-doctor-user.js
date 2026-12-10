
const readline = require('readline');
const bcrypt = require('bcryptjs');
const pool = require('./config/db');

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

function ask(question) {
  return new Promise(resolve => {
    rl.question(question, resolve);
  });
}

async function main() {
  try {
    const name = await ask('Doctor full name: ');
    const email = (await ask('Doctor email: ')).trim().toLowerCase();
    const phone = await ask('Phone number: ');
    const password = await ask('Temporary password: ');

    if (!name.trim() || !email || password.length < 10) {
      throw new Error('Enter valid details. Password must have at least 10 characters.');
    }

    const [existing] = await pool.execute(
      'SELECT id FROM users WHERE email = ?',
      [email]
    );

    if (existing.length) {
      throw new Error('This email is already registered.');
    }

    const passwordHash = await bcrypt.hash(password, 12);

    const [result] = await pool.execute(
      `INSERT INTO users
       (full_name, email, phone, password_hash, role)
       VALUES (?, ?, ?, ?, 'DOCTOR')`,
      [name.trim(), email, phone || null, passwordHash]
    );

    console.log('\nDoctor account created successfully!');
    console.log('User ID:', result.insertId);
    console.log('Email:', email);
    console.log('Role: DOCTOR');
    console.log('Change the temporary password after first login.');

  } catch (error) {
    console.error('\nError:', error.message);
  } finally {
    rl.close();
    await pool.end();
  }
}

main();
