-- Long-lived Google Drive logins, one per user (refresh token encrypted by the app). See backend/src/drive/.
CREATE TABLE IF NOT EXISTS "drive_logins" (
    "user_email" TEXT NOT NULL PRIMARY KEY,
    "refresh_token" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL
);
