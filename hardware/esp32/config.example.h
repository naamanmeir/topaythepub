#pragma once

// Optional firmware-wide settings. Device settings are entered in the setup portal.
const char SETUP_AP_PASSWORD[] = "topaythepub";
const int SETUP_BUTTON_PIN = 0; // BOOT button on common ESP32 boards.
const char NTP_SERVER[] = "pool.ntp.org";

// Empty uses the included public CA bundle. Set a PEM CA for a private CA.
const char SERVER_CA[] = "";
