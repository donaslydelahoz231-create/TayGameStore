-- Perfil del cliente con foto y visibilidad (pedido del dueño, 2026-12-01). Tabla de fotos (un WebP
-- de 256 px ya procesado por el servidor, sin metadatos; tope de 900 KB comprobado por la base) y la
-- visibilidad del perfil: pública al inicio (decisión del dueño); el cliente puede hacerlo privado.
-- Añadir la columna con un valor fijo no reescribe la tabla. No cambia ni borra datos existentes.
CREATE TABLE "profile_avatars" (
	"profile_id" uuid PRIMARY KEY NOT NULL,
	"data" "bytea" NOT NULL,
	"sha256" text NOT NULL,
	"animated" boolean DEFAULT false NOT NULL,
	"byte_size" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "profile_avatars_size_check" CHECK ("profile_avatars"."byte_size" > 0 and "profile_avatars"."byte_size" <= 921600 and octet_length("profile_avatars"."data") = "profile_avatars"."byte_size"),
	CONSTRAINT "profile_avatars_sha_check" CHECK ("profile_avatars"."sha256" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "customer_profiles" ADD COLUMN "visibility" text DEFAULT 'public' NOT NULL;--> statement-breakpoint
ALTER TABLE "profile_avatars" ADD CONSTRAINT "profile_avatars_profile_id_customer_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."customer_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_profiles" ADD CONSTRAINT "customer_profiles_visibility_check" CHECK (visibility in ('public', 'private'));