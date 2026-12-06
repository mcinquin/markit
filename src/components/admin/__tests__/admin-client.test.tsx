import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AdminUser } from "@/types";
import { jsonResponse, mockFetch } from "@/test-utils/mocks";
import { renderWithIntl } from "@/test-utils/i18n";
import { AdminClient } from "../admin-client";

function makeUser(id: string, name: string, isAdmin = false): AdminUser {
  return {
    id,
    name,
    email: `${id}@example.com`,
    isAdmin,
    createdAt: new Date("2024-01-01T00:00:00.000Z"),
    teams: [],
  };
}

const users = [makeUser("admin", "Ada", true), makeUser("u1", "Bob")];

function renderAdmin() {
  return renderWithIntl(
    <AdminClient currentUserId="admin" initialUsers={users} initialInvites={[]} />
  );
}

describe("AdminClient — suppression d'utilisateur", () => {
  let fetchMock: ReturnType<typeof mockFetch>;

  beforeEach(() => {
    fetchMock = mockFetch();
    jest.spyOn(window, "confirm").mockReturnValue(true);
  });

  it("ne propose pas de supprimer son propre compte", () => {
    renderAdmin();

    expect(screen.queryByRole("button", { name: "Supprimer le compte de Ada" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Supprimer le compte de Bob" })).toBeInTheDocument();
  });

  it("supprime l'utilisateur après confirmation", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ ok: true }));
    renderAdmin();

    await userEvent.click(screen.getByRole("button", { name: "Supprimer le compte de Bob" }));

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/admin/users/u1",
      expect.objectContaining({ method: "DELETE" })
    );
    expect(screen.queryByText("Bob")).not.toBeInTheDocument();
    expect(screen.getByText("1 utilisateur")).toBeInTheDocument();
  });

  it("n'appelle pas l'API si la confirmation est annulée", async () => {
    jest.spyOn(window, "confirm").mockReturnValue(false);
    renderAdmin();

    await userEvent.click(screen.getByRole("button", { name: "Supprimer le compte de Bob" }));

    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByText("Bob")).toBeInTheDocument();
  });

  it("affiche l'erreur renvoyée par l'API et garde l'utilisateur", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ error: "Cet utilisateur est le seul propriétaire de 1 équipe." }, 409)
    );
    renderAdmin();

    await userEvent.click(screen.getByRole("button", { name: "Supprimer le compte de Bob" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("seul propriétaire");
    expect(screen.getByText("Bob")).toBeInTheDocument();
  });
});
