# RYT-245 design decisions

The owner answered an options page with phone mockups on 20 December 2026. Decisions for joining a table:

- I1. The DM's "Invitar a la mesa" is one screen: QR plate on top, the table code large below it, primary "Compartir enlace", secondary "Copiar código", a row "Mostrar en la pantalla de la mesa", a row "Invitar por correo" and a line "Caduca el <date> · Renovar".
- I2. A full-screen table view for a tablet or TV: "Únete a <campaign>", a very large QR, the address `rytta.app/unirse` and the code in huge type, and a live column "Ya están aquí" with who has joined and who is entering. One tap closes it.
- I3. After signing in, the Player who opens the link sees a confirmation screen: the campaign's cover and name, "Te invita <DM>", who is already in, primary "Unirme a la mesa" and quiet "Ahora no". After joining, the Player is inside the campaign at "Crea tu personaje".
- I4. A typed code goes through a row "Unirse con un código" in "Mis campañas" that opens a small sheet with six character boxes and primary "Unirme".
- I5. The code lives 7 days, as today's invitations. The DM can renew or change it, and the previous one stops working.
- I6. Differs from the recommended option (B instead of A). The DM approves each entry: the Player sees "Esperando a que <DM> te deje pasar" and the DM gets "<name> quiere unirse" with Aceptar and Rechazar. Nobody enters the campaign until the DM accepts.
- I7. Six characters in two groups, from an alphabet without look-alike characters, for example `K7M 2QX`.
- I8. Email invitations stay as an alternative and improve: several addresses at once, the error shown inside the app (not the browser's bubble), and the copied text carries the table link.

## Open

The technical plan is being written and has not been agreed yet.
