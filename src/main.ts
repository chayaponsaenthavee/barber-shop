import { createApp } from './app.bootstrap.js';

async function bootstrap() {
  const app = await createApp();
  await app.listen(process.env.PORT ?? 3000);
  console.log(
    `Booking app running on http://localhost:${process.env.PORT ?? 3000}`,
  );
}
await bootstrap();
