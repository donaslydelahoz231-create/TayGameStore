-- Equipos de confianza del panel (pedido del dueño, 2026-11-30): tras escribir el código de la app
-- una vez en un equipo, ese equipo entra solo con la contraseña (o Google) durante 30 días. Solo se
-- guarda el hash del token. Tabla nueva: no cambia ni borra filas de otras tablas.
CREATE TABLE "admin_trusted_devices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"user_agent" text,
	"ip_hash" text,
	"expires_at" timestamp with time zone NOT NULL,
	"last_used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "admin_trusted_devices" ADD CONSTRAINT "admin_trusted_devices_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "admin_trusted_devices_token_hash_key" ON "admin_trusted_devices" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "admin_trusted_devices_user_idx" ON "admin_trusted_devices" USING btree ("user_id");