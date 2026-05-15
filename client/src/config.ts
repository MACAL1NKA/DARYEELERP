// src/config.ts
const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL &&
  import.meta.env.VITE_API_BASE_URL !== "undefined"
    ? import.meta.env.VITE_API_BASE_URL
    : "https://daryeel-scik.onrender.com";

export default API_BASE_URL;
