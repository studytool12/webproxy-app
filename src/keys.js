// サーバー同士の署名に使う鍵。利用者が入力することはない。
import crypto from 'node:crypto';
export const newEnv = () => `SHARED_SECRET=${crypto.randomBytes(32).toString('base64url')}\nPI_URL=\nRENDER_URL=\n`;
