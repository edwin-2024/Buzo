import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";

export default defineConfig({
    plugins: [react(), tailwindcss()],
    resolve: {
        alias: {
            "@": path.resolve(__dirname, "./src"),
        },
    },
    build: {
        rolldownOptions: {
            output: {
                codeSplitting: {
                    groups: [
                        {
                            name: "vendor-react",
                            test: /node_modules[/\\](?:react|react-dom|scheduler|react-router|react-router-dom)[/\\]/,
                            priority: 40,
                        },
                        {
                            name: "vendor-leaflet",
                            test: /node_modules[/\\](?:leaflet|react-leaflet|@react-leaflet)[/\\]/,
                            priority: 35,
                        },
                        {
                            name: "vendor-motion",
                            test: /node_modules[/\\](?:motion|framer-motion|motion-dom|motion-utils)[/\\]/,
                            priority: 30,
                        },
                        {
                            name: "vendor-data",
                            test: /node_modules[/\\](?:@tanstack|axios|socket\.io-client|engine\.io-client|zustand)[/\\]/,
                            priority: 25,
                        },
                        {
                            name: "vendor-forms",
                            test: /node_modules[/\\](?:react-hook-form|@hookform|zod)[/\\]/,
                            priority: 22,
                        },
                        {
                            name: "vendor-icons",
                            test: /node_modules[/\\]lucide-react[/\\]/,
                            priority: 20,
                        },
                    ],
                },
            },
        },
    },
    server: {
        port: 5174,
        proxy: {
            "/api": {
                target: "http://localhost:3000",
                changeOrigin: true,
            },
        },
    },
});
