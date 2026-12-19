import { relations } from 'drizzle-orm';
import { integer, pgTable, serial, text, timestamp } from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name'),
  createdAt: timestamp('created_at').defaultNow(),
});

export const savedRuns = pgTable('saved_runs', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id)
    .notNull(),
  kind: text('kind').notNull(),
  title: text('title').notNull(),
  summary: text('summary').notNull(),
  payloadJson: text('payload_json').notNull(),
  createdAt: timestamp('created_at').defaultNow(),
});

export const chatMessages = pgTable('chat_messages', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id)
    .notNull(),
  role: text('role').notNull(),
  model: text('model').notNull(),
  mode: text('mode').notNull(),
  text: text('text').notNull(),
  sourcesJson: text('sources_json'),
  createdAt: timestamp('created_at').defaultNow(),
});

export const gameScores = pgTable('game_scores', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id)
    .notNull(),
  score: integer('score').notNull(),
  level: integer('level').notNull(),
  maxStabilitySec: integer('max_stability_sec').notNull(),
  createdAt: timestamp('created_at').defaultNow(),
});

export const searchItems = pgTable('search_items', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id)
    .notNull(),
  title: text('title').notNull(),
  body: text('body').notNull(),
  category: text('category').notNull(),
  createdAt: timestamp('created_at').defaultNow(),
});

export const usersRelations = relations(users, ({ many }) => ({
  savedRuns: many(savedRuns),
  chatMessages: many(chatMessages),
  gameScores: many(gameScores),
  searchItems: many(searchItems),
}));

export const savedRunsRelations = relations(savedRuns, ({ one }) => ({
  user: one(users, { fields: [savedRuns.userId], references: [users.id] }),
}));

export const chatMessagesRelations = relations(chatMessages, ({ one }) => ({
  user: one(users, { fields: [chatMessages.userId], references: [users.id] }),
}));

export const gameScoresRelations = relations(gameScores, ({ one }) => ({
  user: one(users, { fields: [gameScores.userId], references: [users.id] }),
}));

export const searchItemsRelations = relations(searchItems, ({ one }) => ({
  user: one(users, { fields: [searchItems.userId], references: [users.id] }),
}));
