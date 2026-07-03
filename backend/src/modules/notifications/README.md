# Notifications Module

**Responsibility:** In-app notifications, email delivery, push notifications.

**Owns:** notification records, delivery queue, email templates.

**Publishes:** nothing (terminal consumer).

**Subscribes to:** `CRIME_COMMITTED`, `TRADE_COMPLETED`, `MESSAGE_SENT`, `PLAYER_ATTACKED`, `ACTION_TAKEN`
