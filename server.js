const { createApp } = require('./src/app');

const PORT = Number(process.env.PORT) || 3000;
const app = createApp({ trustProxy: process.env.TRUST_PROXY === '1' ? 1 : false });

app.listen(PORT, () => {
  console.log(`NOBAR "The Sun Gazer" - pemesanan tiket berjalan di http://localhost:${PORT}`);
});
