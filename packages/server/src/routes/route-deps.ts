/**
 * Shared dependency types for route modules.
 */
import type { FastifyRequest, FastifyReply } from "fastify";

export type NetworkGuard = (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
