import { describe, it, expect, beforeEach, afterEach, spyOn } from "bun:test";
import { createServer } from "http";
import { Server as SocketIOServer } from "socket.io";
import { io as Client, Socket as ClientSocket } from "socket.io-client";
import { registerBusSocket } from "../src/realtime/bus.socket";
import { socketAuthMiddleware } from "../src/realtime/socket";
import { signToken } from "../src/lib/jwt";
import { driverRepository } from "../src/repositories/driver.repository";

describe("Real-time Bus Delay Notifications (Job: 004-bus-delay-notifications)", () => {
  let io: SocketIOServer;
  let server: any;
  let serverPort: number;
  let clientSocket: ClientSocket;
  let assignedBusId: string | null;
  let driverSpy: ReturnType<typeof spyOn>;

  beforeEach((done) => {
    assignedBusId = null;
    driverSpy = spyOn(driverRepository, "findByUserId").mockImplementation(
      async (userId: string) =>
        ({
          id: "driver-rec-1",
          userId,
          assignedBusId,
        }) as any
    );

    const driverToken = signToken({ userId: "driver-user-1", role: "DRIVER" });

    server = createServer();
    io = new SocketIOServer(server);
    io.use(socketAuthMiddleware);
    registerBusSocket(io);

    server.listen(() => {
      serverPort = (server.address() as any).port;
      clientSocket = Client(`http://localhost:${serverPort}`, {
        auth: { token: driverToken },
      });
      clientSocket.on("connect", done);
    });
  });

  afterEach(() => {
    driverSpy.mockRestore();
    clientSocket.close();
    io.close();
    server.close();
  });

  it("should broadcast bus:delay to clients joined in the bus room", (done) => {
    const testBusId = "bus-101";
    assignedBusId = testBusId;

    // Client joins the bus room
    clientSocket.emit("bus:join", testBusId);

    // Listen for the broadcasted delay event
    clientSocket.on("bus:delay", (data: any) => {
      expect(data).toBeDefined();
      expect(data.busId).toBe(testBusId);
      expect(data.delayMinutes).toBe(15);
      expect(data.reason).toBe("Heavy traffic at Silk Board junction");
      expect(typeof data.timestamp).toBe("string");
      done();
    });

    // Authorized driver emits delay report
    setTimeout(() => {
      clientSocket.emit("bus:delay", {
        busId: testBusId,
        delayMinutes: 15,
        reason: "Heavy traffic at Silk Board junction"
      });
    }, 50);
  });

  it("should reject delay events missing busId or with negative delay", (done) => {
    let receivedInvalidEvent = false;
    assignedBusId = "bus-invalid";

    clientSocket.emit("bus:join", "bus-invalid");

    clientSocket.on("bus:delay", () => {
      receivedInvalidEvent = true;
    });

    // Emit invalid events
    clientSocket.emit("bus:delay", {
      busId: "",
      delayMinutes: 10
    });

    clientSocket.emit("bus:delay", {
      busId: "bus-invalid",
      delayMinutes: -5
    });

    setTimeout(() => {
      expect(receivedInvalidEvent).toBe(false);
      done();
    }, 100);
  });
});
