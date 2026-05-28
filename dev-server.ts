import { createApp } from "./server";

async function startServer() {
  const app = await createApp();
  const PORT = Number(process.env.PORT || 3010);

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running in ${process.env.NODE_ENV || "development"} mode on port ${PORT}`);
  });
}

void startServer();
