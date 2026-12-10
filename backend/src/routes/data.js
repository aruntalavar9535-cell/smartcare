const router = require('express').Router();
const pool = require('../config/db');
const { allow } = require('../middleware/auth');

const resources = {
 departments: {table:'departments', fields:['name','description'], roles:['ADMIN']},
 patients: {table:'patients', fields:['patient_code','date_of_birth','gender','blood_group','address','emergency_contact','allergies','user_id'], roles:['ADMIN','RECEPTIONIST','DOCTOR','NURSE']},
 doctors: {table:'doctors', fields:['user_id','department_id','specialization','qualification','consultation_fee','availability'], roles:['ADMIN']},
 appointments: {table:'appointments', fields:['patient_id','doctor_id','appointment_at','reason','status','created_by'], roles:['ADMIN','RECEPTIONIST','DOCTOR']},
 prescriptions: {table:'prescriptions', fields:['patient_id','doctor_id','appointment_id','diagnosis','notes'], roles:['ADMIN','DOCTOR']},
 lab_orders: {table:'lab_orders', fields:['patient_id','ordered_by','test_name','instructions','status','result_text','result_file_url','completed_at'], roles:['ADMIN','DOCTOR','LAB_TECH']},
 medicines: {table:'medicines', fields:['name','category','batch_number','quantity','reorder_level','unit_price','expiry_date'], roles:['ADMIN','PHARMACIST']},
 invoices: {table:'invoices', fields:['invoice_number','patient_id','subtotal','tax','total','status'], roles:['ADMIN','RECEPTIONIST']}
};
router.get('/dashboard', async (req,res)=>{
 try {
  const [[p]]=await pool.query('SELECT COUNT(*) total FROM patients');
  const [[d]]=await pool.query('SELECT COUNT(*) total FROM doctors');
  const [[a]]=await pool.query("SELECT COUNT(*) total FROM appointments WHERE DATE(appointment_at)=CURDATE()");
  const [[b]]=await pool.query("SELECT COALESCE(SUM(total),0) total FROM invoices WHERE MONTH(created_at)=MONTH(CURDATE()) AND YEAR(created_at)=YEAR(CURDATE())");
  const [recent]=await pool.query(`SELECT a.id,a.appointment_at,a.status,p.patient_code,u.full_name patient_name,du.full_name doctor_name FROM appointments a JOIN patients p ON p.id=a.patient_id LEFT JOIN users u ON u.id=p.user_id JOIN doctors doc ON doc.id=a.doctor_id JOIN users du ON du.id=doc.user_id ORDER BY a.appointment_at DESC LIMIT 8`);
  res.json({stats:{patients:p.total,doctors:d.total,todayAppointments:a.total,monthlyBilling:b.total},recentAppointments:recent});
 } catch(e){console.error(e);res.status(500).json({message:'Dashboard unavailable'});}
});
router.get('/:resource', async (req,res)=>{
 const cfg=resources[req.params.resource]; if(!cfg)return res.status(404).json({message:'Unknown resource'});
 if(!cfg.roles.includes(req.user.role))return res.status(403).json({message:'Permission denied'});
 try {
  let sql=`SELECT * FROM ${cfg.table} ORDER BY id DESC LIMIT 300`;
  if(req.params.resource==='patients') sql=`SELECT p.*,u.full_name,u.email,u.phone FROM patients p LEFT JOIN users u ON u.id=p.user_id ORDER BY p.id DESC LIMIT 300`;
  if(req.params.resource==='doctors') sql=`SELECT d.*,u.full_name,u.email,u.phone,dep.name department_name FROM doctors d JOIN users u ON u.id=d.user_id JOIN departments dep ON dep.id=d.department_id ORDER BY d.id DESC LIMIT 300`;
  if(req.params.resource==='appointments') sql=`SELECT a.*,p.patient_code,pu.full_name patient_name,du.full_name doctor_name FROM appointments a JOIN patients p ON p.id=a.patient_id LEFT JOIN users pu ON pu.id=p.user_id JOIN doctors d ON d.id=a.doctor_id JOIN users du ON du.id=d.user_id ORDER BY a.appointment_at DESC LIMIT 300`;
  const [rows]=await pool.query(sql);res.json({data:rows});
 }catch(e){console.error(e);res.status(500).json({message:'Could not load records'});}
});
router.post('/:resource', async(req,res)=>{
 const cfg=resources[req.params.resource];if(!cfg)return res.status(404).json({message:'Unknown resource'});
 if(!cfg.roles.includes(req.user.role))return res.status(403).json({message:'Permission denied'});
 try{
  const fields=cfg.fields.filter(f=>Object.prototype.hasOwnProperty.call(req.body,f));
  if(!fields.length)return res.status(400).json({message:'No valid fields supplied'});
  for(const f of fields) if(req.body[f]===undefined)return res.status(400).json({message:`Invalid ${f}`});
  const vals=fields.map(f=>req.body[f]);
  if(req.params.resource==='appointments') { fields.push('created_by'); vals.push(req.user.id); }
  const sql=`INSERT INTO ${cfg.table} (${fields.join(',')}) VALUES (${fields.map(()=>'?').join(',')})`;
  const [result]=await pool.execute(sql,vals);res.status(201).json({message:'Record created',id:result.insertId});
 }catch(e){console.error(e);res.status(400).json({message:'Could not create record. Check required fields and linked IDs.'});}
});
router.patch('/:resource/:id', async(req,res)=>{
 const cfg=resources[req.params.resource];if(!cfg)return res.status(404).json({message:'Unknown resource'});
 if(!cfg.roles.includes(req.user.role))return res.status(403).json({message:'Permission denied'});
 try{
  const fields=cfg.fields.filter(f=>Object.prototype.hasOwnProperty.call(req.body,f));
  if(!fields.length)return res.status(400).json({message:'No editable fields supplied'});
  const sql=`UPDATE ${cfg.table} SET ${fields.map(f=>`${f}=?`).join(',')} WHERE id=?`;
  const [r]=await pool.execute(sql,[...fields.map(f=>req.body[f]),req.params.id]);
  if(!r.affectedRows)return res.status(404).json({message:'Record not found'});
  res.json({message:'Record updated'});
 }catch(e){console.error(e);res.status(400).json({message:'Could not update record'});}
});
module.exports=router;
