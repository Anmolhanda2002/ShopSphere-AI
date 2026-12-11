'use strict';
const User = require('../models/User');
const Address = require('../models/Address');
const { mulberry32 } = require('./productGenerator');

const FIRST = ['Aarav', 'Vivaan', 'Aditya', 'Ishaan', 'Kabir', 'Arjun', 'Reyansh', 'Rohan', 'Ananya', 'Diya', 'Saanvi', 'Aadhya', 'Myra', 'Kiara', 'Ira', 'Meera', 'Neha', 'Pooja', 'Rahul', 'Sneha', 'Vikram', 'Karan', 'Riya', 'Tanvi', 'Nikhil', 'Farhan', 'Zoya', 'Harpreet', 'Lakshmi', 'Joseph'];
const LAST = ['Sharma', 'Verma', 'Iyer', 'Nair', 'Reddy', 'Gupta', 'Mehta', 'Kapoor', 'Das', 'Banerjee', 'Singh', 'Khan', 'Joshi', 'Menon', 'Pillai', 'Rao', 'Patel', 'Shah', 'Fernandes', 'Thomas'];
const CITIES = [['Bengaluru', 'Karnataka', '560001'], ['Mumbai', 'Maharashtra', '400001'], ['New Delhi', 'Delhi', '110001'], ['Chennai', 'Tamil Nadu', '600001'], ['Hyderabad', 'Telangana', '500001'], ['Pune', 'Maharashtra', '411001'], ['Kolkata', 'West Bengal', '700001'], ['Kochi', 'Kerala', '682001'], ['Jaipur', 'Rajasthan', '302001'], ['Ahmedabad', 'Gujarat', '380001']];

/** Demo customers (password Customer@123). Idempotent by email. */
async function seedUsers(count = 40) {
  const rnd = mulberry32(42);
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const passwordHash = await User.hashPassword('Customer@123');
  let created = 0;
  const demo = [{ name: 'Demo Customer', email: 'customer@shopsphere.local' }];
  for (let i = 0; i < count; i += 1) {
    const name = `${FIRST[i % FIRST.length]} ${LAST[(i * 7) % LAST.length]}`;
    demo.push({ name, email: `${name.toLowerCase().replace(/[^a-z]+/g, '.')}${i}@example.com` });
  }
  for (const u of demo) {
    // eslint-disable-next-line no-await-in-loop
    const res = await User.updateOne({ email: u.email }, { $setOnInsert: { ...u, passwordHash, role: 'customer', emailVerified: true, phone: `9${String(Math.floor(rnd() * 1e9)).padStart(9, '0')}`, createdAt: new Date(Date.now() - Math.floor(rnd() * 120) * 86400000), 'preferences.marketing': rnd() > 0.5 } }, { upsert: true });
    if (res.upsertedCount) {
      created += 1;
      const user = await User.findOne({ email: u.email }); // eslint-disable-line no-await-in-loop
      const [city, state, pin] = pick(CITIES);
      await Address.create({ user: user._id, label: 'Home', fullName: u.name, phone: user.phone, line1: `${Math.floor(rnd() * 400) + 1}, ${pick(['MG Road', 'Park Street', 'Linking Road', 'Anna Salai', 'Banjara Hills', 'FC Road', 'Residency Road'])}`, city, state, postalCode: pin, isDefault: true }); // eslint-disable-line no-await-in-loop
    }
  }
  return { customers: demo.length, created };
}

module.exports = seedUsers;
require('./seedUtils').cli('users', seedUsers, module);
