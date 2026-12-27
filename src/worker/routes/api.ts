import { Hono } from "hono";
import type { AppEnv } from "../types";
import { authorKeyMiddleware } from "./boardGate";
import { authRoutes } from "./authRoutes";
import { adminRoutes } from "./adminRoutes";
import { boardRoutes } from "./boardRoutes";
import { whiteboardRoutes } from "./whiteboardRoutes";
import { mediaRoutes } from "./mediaRoutes";
import { sandboxRoutes } from "./sandboxRoutes";
import { registerPublicDocRoutes } from "./docRoutes";
import { aiRoutes } from "./aiRoutes";

export const api = new Hono<AppEnv>();

api.use("*", authorKeyMiddleware);
api.route("/", authRoutes);
registerPublicDocRoutes(api);
api.route("/admin", adminRoutes);
api.route("/", aiRoutes);
api.route("/", boardRoutes);
api.route("/", sandboxRoutes);
api.route("/", whiteboardRoutes);
api.route("/", mediaRoutes);
