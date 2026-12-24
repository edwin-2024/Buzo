import { describe, it, expect, beforeEach, afterEach, spyOn } from "bun:test";
import { createServer } from "http";
import { Server as SocketIOServer } from "socket.io";
import { io as Client, Socket as ClientSocket } from "socket.io-client";
import { registerBusSocket } from "../src/realtime/bus.socket";
import { socketAuthMiddleware } from "../src/realtime/socket";
import { signToken } from "../src/lib/jwt";
import { driverRepository } from "../src/repositories/driver.repository";

describe("Real-time Driver Rest-Break Status (Job: 005-driver-break-status)", () => {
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

  it("should broadcast bus:break to clients joined in the bus room", (done) => {
    const testBusId = "bus-202";
    assignedBusId = testBusId;

    // Client joins the bus room
    clientSocket.emit("bus:join", testBusId);

    // Listen for the broadcasted break event
    clientSocket.on("bus:break", (data: any) => {
      expect(data).toBeDefined();
      expect(data.busId).toBe(testBusId);
      expect(data.tripId).toBe("trip-999");
      expect(data.onBreak).toBe(true);
      expect(data.reason).toBe("Scheduled rest break at Highway Oasis");
      expect(typeof data.timestamp).toBe("string");
      done();
    });

    // Driver emits break event
    setTimeout(() => {
      clientSocket.emit("bus:break", {
        busId: testBusId,
        tripId: "trip-999",
        onBreak: true,
        reason: "Scheduled rest break at Highway Oasis"
      });
    }, 50);
  });

  it("should broadcast resumption event when onBreak is false", (done) => {
    const testBusId = "bus-303";
    assignedBusId = testBusId;

    clientSocket.emit("bus:join", testBusId);

    clientSocket.on("bus:break", (data: any) => {
      expect(data).toBeDefined();
      expect(data.busId).toBe(testBusId);
      expect(data.onBreak).toBe(false);
      expect(typeof data.timestamp).toBe("string");
      done();
    });

    setTimeout(() => {
      clientSocket.emit("bus:break", {
        busId: testBusId,
        onBreak: false
      });
    }, 50);
  });

  it("should reject break events missing busId or with non-boolean onBreak", (done) => {
    let receivedInvalidEvent = false;
    assignedBusId = "bus-invalid";

    clientSocket.emit("bus:join", "bus-invalid");

    clientSocket.on("bus:break", () => {
      receivedInvalidEvent = true;
    });

    // Emit invalid events
    clientSocket.emit("bus:break", {
      busId: "",
      onBreak: true
    });

    clientSocket.emit("bus:break", {
      busId: "bus-invalid",
      onBreak: "true" as any
    });

    clientSocket.emit("bus:break", {
      busId: "bus-invalid"
    } as any);

    setTimeout(() => {
      expect(receivedInvalidEvent).toBe(false);
      done();
    }, 100);
  });
});
