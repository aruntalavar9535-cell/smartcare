require('dotenv').config();
const bcrypt=require('bcryptjs');const pool=require('./config/db');
(async()=>{try{
 const email='admin@smartcare.local';const [rows]=await pool.execute('SELECT id FROM users WHERE email=?',[email]);
 if(rows.length){console.log('Admin already exists; no changes made.');process.exit(0);}
 const hash=await bcrypt.hash('Admin@12345',12);
 await pool.execute('INSERT INTO users(full_name,email,password_hash,role) VALUES(?,?,?,?)',['System Administrator',email,hash,'ADMIN']);
 console.log('Seeded admin: admin@smartcare.local / Admin@12345. Change this password immediately.');
}catch(e){console.error(e);process.exitCode=1;}finally{await pool.end();}})();
