// 手元の動作確認用。鍵は使い捨てのテスト値で、localhostだけで待ち受ける。
import { hashPassword } from '../src/auth.js';
const role = process.argv[2] === 'pi' ? 'pi' : 'render';
Object.assign(process.env, { ROLE: role, BIND: '127.0.0.1', PORT: role === 'pi' ? '8802' : '8801', PASSWORD_HASH: await hashPassword('dev-password-1', Buffer.alloc(16)), ADMIN_HASH: await hashPassword('dev-admin-1', Buffer.alloc(16)), SHARED_SECRET: 'dev-secret-'.repeat(4),
  PI_URL: 'http://localhost:8802', RENDER_URL: 'http://localhost:8801' });
await import('../src/main.js');
