import { readEnvironment } from "./config/env.js";
import { app } from "./app.js";

const env = readEnvironment();

const PORT = env.PORT;

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
