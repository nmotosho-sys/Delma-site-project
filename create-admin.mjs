import {openDatabase} from './database.mjs';
import {addStaff} from './staff.mjs';

const [email, name] = process.argv.slice(2);
let password = '';
process.stdin.setEncoding('utf8');
for await (const chunk of process.stdin) password += chunk;
const db = openDatabase();
try {
  const error = await addStaff(db, {email, name, role: 'admin', password: password.trimEnd()});
  if (error) {
    console.error(error);
    process.exitCode = 1;
  } else {
    console.log('Administrator created.');
  }
} finally {
  db.close();
}

