'use strict';
const { describe, test, before: beforeAll, after: afterAll } = require('node:test');
const { expect } = require('expect');
const { setup, teardown, api, registerCustomer, staffToken, auth } = require('./helpers');
const { devOutbox } = require('../src/integrations/email/emailService');

beforeAll(setup);
afterAll(teardown);

describe('Authentication', () => {
  test('register returns tokens and /me works', async () => {
    const { token, user } = await registerCustomer('reg');
    expect(user.role).toBe('customer');
    expect(user.passwordHash).toBeUndefined();
    const me = await api().get('/api/v1/auth/me').set(auth(token));
    expect(me.status).toBe(200);
    expect(me.body.data.permissions).toEqual([]);
  });

  test('duplicate registration is rejected', async () => {
    const { email } = await registerCustomer('dup');
    const res = await api().post('/api/v1/auth/register').send({ name: 'X Y', email, password: 'Passw0rd!x' });
    expect(res.status).toBe(409);
  });

  test('weak password fails validation', async () => {
    const res = await api().post('/api/v1/auth/register').send({ name: 'Weak', email: 'weak@test.local', password: 'short' });
    expect(res.status).toBe(400);
    expect(res.body.errors.length).toBeGreaterThan(0);
  });

  test('login with wrong password gives generic 401; lockout after 5 attempts', async () => {
    const { email } = await registerCustomer('lock');
    for (let i = 0; i < 5; i += 1) {
      // eslint-disable-next-line no-await-in-loop
      const r = await api().post('/api/v1/auth/login').send({ email, password: 'WrongPass1' });
      expect(r.status).toBe(401);
      expect(r.body.message).toBe('Invalid email or password');
    }
    const locked = await api().post('/api/v1/auth/login').send({ email, password: 'Passw0rd!x' });
    expect(locked.status).toBe(423);
  });

  test('refresh token rotation and reuse detection', async () => {
    const { refreshToken } = await registerCustomer('rot');
    const r1 = await api().post('/api/v1/auth/refresh').send({ refreshToken, client: 'mobile' });
    expect(r1.status).toBe(200);
    expect(r1.body.data.refreshToken).not.toBe(refreshToken);
    // reusing the rotated token revokes the family
    const reuse = await api().post('/api/v1/auth/refresh').send({ refreshToken, client: 'mobile' });
    expect(reuse.status).toBe(401);
    const afterReuse = await api().post('/api/v1/auth/refresh').send({ refreshToken: r1.body.data.refreshToken, client: 'mobile' });
    expect(afterReuse.status).toBe(401);
  });

  test('web refresh uses httpOnly cookie and requires CSRF header', async () => {
    const { email } = await registerCustomer('cookie');
    const login = await api().post('/api/v1/auth/login').send({ email, password: 'Passw0rd!x' });
    const cookie = login.headers['set-cookie'].find((c) => c.startsWith('ss_rt='));
    expect(cookie).toMatch(/HttpOnly/i);
    expect(login.body.data.refreshToken).toBeUndefined();
    const noHeader = await api().post('/api/v1/auth/refresh').set('Cookie', cookie).send({});
    expect(noHeader.status).toBe(403);
    const ok = await api().post('/api/v1/auth/refresh').set('Cookie', cookie).set('X-Requested-With', 'XMLHttpRequest').send({});
    expect(ok.status).toBe(200);
  });

  test('forgot + reset password via emailed token, then old sessions are revoked', async () => {
    const { email, refreshToken } = await registerCustomer('reset');
    await api().post('/api/v1/auth/forgot-password').send({ email }).expect(200);
    const mail = devOutbox.find((m) => m.to === email && /Reset/.test(m.subject));
    const token = /token=([a-f0-9]+)/.exec(mail.text)[1];
    await api().post('/api/v1/auth/reset-password').send({ token, password: 'NewPassw0rd' }).expect(200);
    await api().post('/api/v1/auth/login').send({ email, password: 'NewPassw0rd' }).expect(200);
    await api().post('/api/v1/auth/refresh').send({ refreshToken, client: 'mobile' }).expect(401);
    // unknown email still returns 200 (no enumeration)
    await api().post('/api/v1/auth/forgot-password').send({ email: 'nobody@nowhere.test' }).expect(200);
  });

  test('email verification', async () => {
    const { email, token } = await registerCustomer('verify');
    const mail = devOutbox.find((m) => m.to === email && /Verify/.test(m.subject));
    const vt = /token=([a-f0-9]+)/.exec(mail.text)[1];
    await api().post('/api/v1/auth/verify-email').send({ token: vt }).expect(200);
    const me = await api().get('/api/v1/auth/me').set(auth(token));
    expect(me.body.data.emailVerified).toBe(true);
  });
});

describe('Role & permission enforcement (backend)', () => {
  test('customers cannot use admin APIs or staff login', async () => {
    const { token, email } = await registerCustomer('noadmin');
    await api().get('/api/v1/admin/dashboard').set(auth(token)).expect(403);
    await api().post('/api/v1/auth/admin/login').send({ email, password: 'Passw0rd!x' }).expect(403);
    await api().get('/api/v1/admin/products').expect(401);
  });

  test('roles only access permitted modules', async () => {
    const pm = await staffToken('products@shopsphere.local', 'Staff@12345');
    await api().get('/api/v1/admin/products').set(auth(pm)).expect(200);
    await api().get('/api/v1/admin/orders').set(auth(pm)).expect(403);
    const analyst = await staffToken('analyst@shopsphere.local', 'Staff@12345');
    await api().get('/api/v1/admin/dashboard?range=30d').set(auth(analyst)).expect(200);
    await api().post('/api/v1/admin/coupons').set(auth(analyst)).send({ code: 'NOPE10', type: 'fixed', value: 1000 }).expect(403);
    const support = await staffToken('support@shopsphere.local', 'Staff@12345');
    await api().get('/api/v1/admin/support/conversations').set(auth(support)).expect(200);
    await api().get('/api/v1/admin/ai/config').set(auth(support)).expect(403);
    const admin = await staffToken();
    await api().get('/api/v1/admin/roles').set(auth(admin)).expect(200);
  });
});
