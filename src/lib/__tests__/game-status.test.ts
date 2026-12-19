import { getGameStatus } from "@/lib/game-status";

describe("getGameStatus", () => {
  it("draft : jamais lancée", () => {
    expect(getGameStatus({ isActive: false, playedAt: null })).toBe("draft");
  });

  it("active : en cours, quelle que soit la date", () => {
    expect(getGameStatus({ isActive: true, playedAt: new Date() })).toBe("active");
    expect(getGameStatus({ isActive: true, playedAt: null })).toBe("active");
  });

  it("ended : lancée puis terminée (date ou chaîne ISO)", () => {
    expect(getGameStatus({ isActive: false, playedAt: new Date() })).toBe("ended");
    expect(getGameStatus({ isActive: false, playedAt: "2026-01-01T10:00:00.000Z" })).toBe("ended");
  });
});
