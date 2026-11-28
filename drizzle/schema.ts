import { pgTable, pgEnum, serial, integer, text, timestamp, varchar, boolean, uniqueIndex } from "drizzle-orm/pg-core";

// Define enums first
export const roleEnum = pgEnum("role", ["user", "admin"]);
export const transactionTypeEnum = pgEnum("transaction_type", ["INCOME", "EXPENSE"]);
export const transactionStatusEnum = pgEnum("transaction_status", ["PENDING", "PAID", "OVERDUE"]);
export const whatsappStatusEnum = pgEnum("whatsapp_status", ["RECEIVED", "TRANSCRIBED", "EXTRACTED", "CONFIRMED", "REJECTED"]);
export const paymentMethodTypeEnum = pgEnum("payment_method_type", ["CREDIT_CARD", "DEBIT_CARD", "PIX", "CASH", "BANK_TRANSFER", "TED", "BOLETO", "EXCHANGE", "OTHER"]);
export const attachmentTypeEnum = pgEnum("attachment_type", ["NOTA_FISCAL", "DOCUMENTOS", "BOLETO", "COMPROVANTE_PAGAMENTO"]);

// Organization plan enum
export const orgPlanEnum = pgEnum("org_plan", ["free", "pro", "enterprise"]);

// User status enum
export const userStatusEnum = pgEnum("user_status", ["active", "suspended", "banned"]);

/**
 * Core user table backing auth flow.
 */
export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  openId: varchar("openId", { length: 64 }).notNull().unique(),
  name: text("name"),
  email: varchar("email", { length: 320 }),
  loginMethod: varchar("loginMethod", { length: 64 }),
  role: roleEnum("role").default("user").notNull(),
  status: userStatusEnum("status").default("active").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().notNull(),
  lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
  googleCalendarRefreshToken: text("googleCalendarRefreshToken"), // Token para sync com Google Calendar
  googleCalendarConnectedAt: timestamp("googleCalendarConnectedAt"), // Quando conectou
  onboardingCompleted: boolean("onboardingCompleted").default(false).notNull(), // Tour de onboarding concluído
  whatsappPhone: varchar("whatsappPhone", { length: 30 }), // Número vinculado ao bot WhatsApp (formato: 5511999999999)
  whatsappVerified: boolean("whatsappVerified").default(false).notNull(), // Número verificado
  whatsappVerifyCode: varchar("whatsappVerifyCode", { length: 10 }), // Código de verificação temporário
  whatsappVerifyExpires: timestamp("whatsappVerifyExpires"), // Expiração do código
  whatsappLid: varchar("whatsappLid", { length: 100 }), // Linked ID do WhatsApp Business (formato: 21912939925650@lid)
});

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;

/**
 * Organizations table - Tenant isolation for SaaS multi-tenancy.
 * Each organization represents a customer account (company, individual, etc.)
 */
export const organizations = pgTable("organizations", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 255 }).notNull(),
  slug: varchar("slug", { length: 100 }).unique(), // URL-friendly identifier (future use)
  plan: orgPlanEnum("plan").default("free").notNull(),
  ownerId: integer("ownerId").notNull().references(() => users.id, { onDelete: "restrict" }),
  // Billing info (future use)
  stripeCustomerId: varchar("stripeCustomerId", { length: 255 }),
  stripeSubscriptionId: varchar("stripeSubscriptionId", { length: 255 }),
  trialEndsAt: timestamp("trialEndsAt"),
  planExpiresAt: timestamp("planExpiresAt"),
  // Metadata
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().notNull(),
});

export type Organization = typeof organizations.$inferSelect;
export type InsertOrganization = typeof organizations.$inferInsert;

/**
 * Organization Members table - Users belonging to an organization.
 * Supports multiple users per organization (team feature, future use).
 */
export const orgMemberRoleEnum = pgEnum("org_member_role", ["owner", "admin", "member"]);

export const organizationMembers = pgTable("organization_members", {
  id: serial("id").primaryKey(),
  organizationId: integer("organizationId").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  userId: integer("userId").notNull().references(() => users.id, { onDelete: "cascade" }),
  role: orgMemberRoleEnum("role").default("member").notNull(),
  joinedAt: timestamp("joinedAt").defaultNow().notNull(),
});

export type OrganizationMember = typeof organizationMembers.$inferSelect;
export type InsertOrganizationMember = typeof organizationMembers.$inferInsert;

/**
 * Entities table - Dynamic financial modules (Fazenda 1, Fazenda 2, Empresa, etc.)
 */
export const entities = pgTable("entities", {
  id: serial("id").primaryKey(),
  organizationId: integer("organizationId").references(() => organizations.id, { onDelete: "cascade" }), // Multi-tenancy
  userId: integer("userId").notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  description: text("description"),
  color: varchar("color", { length: 7 }).default("#2563EB"),
  displayOrder: integer("displayOrder").default(0).notNull(),
  temporaryRentalEnabled: boolean("temporaryRentalEnabled").default(false).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().notNull(),
});

export type Entity = typeof entities.$inferSelect;
export type InsertEntity = typeof entities.$inferInsert;

/**
 * Categories table - Tags for transaction classification
 */
export const categories = pgTable("categories", {
  id: serial("id").primaryKey(),
  organizationId: integer("organizationId").references(() => organizations.id, { onDelete: "cascade" }), // Multi-tenancy
  userId: integer("userId").notNull(), // Owner of the category
  entityId: integer("entityId"), // Optional: if set, category is exclusive to this entity
  name: varchar("name", { length: 255 }).notNull(),
  type: transactionTypeEnum("type").notNull(),
  color: varchar("color", { length: 7 }).default("#6B7280"),
  icon: varchar("icon", { length: 50 }),
  parentId: integer("parentId"), // Self-reference: null = categoria pai, number = subcategoria
  isActive: boolean("isActive").default(true).notNull(), // Soft delete — preserva histórico
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().notNull(),
});

export type Category = typeof categories.$inferSelect;
export type InsertCategory = typeof categories.$inferInsert;

/**
 * Transactions table - Receitas e Despesas
 */
export const transactions = pgTable("transactions", {
  id: serial("id").primaryKey(),
  entityId: integer("entityId").notNull(),
  type: transactionTypeEnum("type").notNull(),
  description: text("description").notNull(),
  amount: integer("amount").notNull(), // Stored in cents to avoid decimal issues
  dueDate: timestamp("dueDate").notNull(),
  paymentDate: timestamp("paymentDate"),
  status: transactionStatusEnum("status").default("PENDING").notNull(),
  categoryId: integer("categoryId"),
  bankAccountId: integer("bankAccountId"),
  paymentMethodId: integer("paymentMethodId"),
  isRecurring: boolean("isRecurring").default(false).notNull(),
  recurrencePattern: text("recurrencePattern"), // JSON: { frequency: 'daily'|'weekly'|'monthly'|'yearly', interval: number, endDate?: string }
  parentTransactionId: integer("parentTransactionId"), // For recurring transactions
   notes: text("notes"),
  // Data real da compra (para cartão de crédito — diferente do dueDate que é o vencimento da fatura)
  purchaseDate: timestamp("purchaseDate"),
  // Origem da transação: MANUAL (cadastrada pelo usuário) ou OFX (importada do extrato bancário)
  importOrigin: varchar("importOrigin", { length: 10 }).default("MANUAL").notNull(),
  // Referência ao registro OFX original (quando importOrigin = 'OFX')
  ofxTransactionId: integer("ofxTransactionId"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().notNull(),
});
export type Transaction = typeof transactions.$inferSelect;
export type InsertTransaction = typeof transactions.$inferInsert;

/**
 * Attachments table - Comprovantes e documentos
 */
export const attachments = pgTable("attachments", {
  id: serial("id").primaryKey(),
  transactionId: integer("transactionId").notNull(),
  filename: varchar("filename", { length: 255 }).notNull(),
  blobUrl: text("blobUrl").notNull(), // Vercel Blob URL
  fileSize: integer("fileSize").notNull(), // Size in bytes
  mimeType: varchar("mimeType", { length: 127 }).notNull(),
  type: attachmentTypeEnum("type").default("DOCUMENTOS").notNull(), // Tipo de documento
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type Attachment = typeof attachments.$inferSelect;
export type InsertAttachment = typeof attachments.$inferInsert;

/**
 * WhatsApp Messages table - Track WhatsApp interactions
 */
export const whatsappMessages = pgTable("whatsapp_messages", {
  id: serial("id").primaryKey(),
  organizationId: integer("organizationId").references(() => organizations.id, { onDelete: "cascade" }), // Multi-tenancy
  userId: integer("userId").notNull(),
  messageId: varchar("messageId", { length: 255 }).notNull().unique(),
  from: varchar("from", { length: 50 }).notNull(),
  audioUrl: text("audioUrl"),
  transcription: text("transcription"),
  extractedData: text("extractedData"), // JSON: { amount, date, description, category }
  status: whatsappStatusEnum("status").default("RECEIVED").notNull(),
  transactionId: integer("transactionId"), // Linked transaction if confirmed
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().notNull(),
});

export type WhatsAppMessage = typeof whatsappMessages.$inferSelect;
export type InsertWhatsAppMessage = typeof whatsappMessages.$inferInsert;

/**
 * Bank Accounts table - Contas Correntes por entidade
 */
export const bankAccounts = pgTable("bank_accounts", {
  id: serial("id").primaryKey(),
  organizationId: integer("organizationId").references(() => organizations.id, { onDelete: "cascade" }), // Multi-tenancy
  userId: integer("userId").notNull(), // Owner of the account
  entityId: integer("entityId"), // Optional: if set, account is exclusive to this entity
  name: varchar("name", { length: 255 }).notNull(),
  bank: varchar("bank", { length: 255 }),
  accountNumber: varchar("accountNumber", { length: 50 }),
  balance: integer("balance").default(0).notNull(), // Stored in cents
  color: varchar("color", { length: 7 }).default("#6B7280"),
  isActive: boolean("isActive").default(true).notNull(),
  isDefault: boolean("isDefault").default(false).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().notNull(),
});

export type BankAccount = typeof bankAccounts.$inferSelect;
export type InsertBankAccount = typeof bankAccounts.$inferInsert;

/**
 * Payment Methods table - Meios de Pagamento por entidade
 */
export const paymentMethods = pgTable("payment_methods", {
  id: serial("id").primaryKey(),
  organizationId: integer("organizationId").references(() => organizations.id, { onDelete: "cascade" }), // Multi-tenancy
  userId: integer("userId").notNull(), // Owner of the payment method
  entityId: integer("entityId"), // Optional: if set, payment method is exclusive to this entity
  name: varchar("name", { length: 255 }).notNull(),
  type: paymentMethodTypeEnum("type").notNull(),
  transactionType: transactionTypeEnum("transactionType").default("EXPENSE").notNull(), // INCOME or EXPENSE
  color: varchar("color", { length: 7 }).default("#6B7280"),
  isActive: boolean("isActive").default(true).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().notNull(),
});

export type PaymentMethod = typeof paymentMethods.$inferSelect;
export type InsertPaymentMethod = typeof paymentMethods.$inferInsert;

/**
 * Investment enums
 */
export const investmentTypeEnum = pgEnum("investment_type", [
  "ACAO",           // Ações
  "FII",            // Fundos Imobiliários
  "TESOURO_DIRETO", // Tesouro Direto
  "CDB",            // Certificado de Depósito Bancário
  "LCI",            // Letra de Crédito Imobiliário
  "LCA",            // Letra de Crédito do Agronegócio
  "FUNDO",          // Fundos de Investimento
  "CRIPTO",         // Criptomoedas
  "OUTRO"           // Outros
]);

export const investmentTransactionTypeEnum = pgEnum("investment_transaction_type", [
  "BUY",      // Compra
  "SELL",     // Venda
  "DIVIDEND", // Dividendo
  "INTEREST", // Juros
  "FEE"       // Taxa
]);

export const priceSourceEnum = pgEnum("price_source", [
  "WEB_SCRAPING",
  "API",
  "MANUAL"
]);

/**
 * Investments table - Aplicações financeiras por entidade
 */
export const investments = pgTable("investments", {
  id: serial("id").primaryKey(),
  organizationId: integer("organizationId").references(() => organizations.id, { onDelete: "cascade" }), // Multi-tenancy
  entityId: integer("entityId").notNull(),
  userId: integer("userId").notNull(),
  
  // Informações básicas
  name: varchar("name", { length: 255 }).notNull(),
  type: investmentTypeEnum("type").notNull(),
  ticker: varchar("ticker", { length: 20 }), // Código do ativo (ex: PETR4, MXRF11)
  institution: varchar("institution", { length: 255 }), // Instituição financeira
  
  // Valores
  initialAmount: integer("initialAmount").notNull(), // Valor inicial em centavos
  currentAmount: integer("currentAmount"), // Valor atual em centavos
  quantity: integer("quantity"), // Quantidade de cotas/ações (em milésimos para precisão)
  averagePrice: integer("averagePrice"), // Preço médio em centavos
  currentPrice: integer("currentPrice"), // Preço atual em centavos
  
  // Rentabilidade
  profitLoss: integer("profitLoss"), // Lucro/Prejuízo em centavos
  profitLossPercent: integer("profitLossPercent"), // Lucro/Prejuízo em centésimos de % (ex: 1050 = 10.50%)
  dailyChange: integer("dailyChange"), // Variação diária em centésimos de %
  
  // Datas
  purchaseDate: timestamp("purchaseDate").notNull(),
  maturityDate: timestamp("maturityDate"), // Data de vencimento (para renda fixa)
  lastUpdate: timestamp("lastUpdate"), // Última atualização de preço
  
  // Configurações
  autoUpdate: boolean("autoUpdate").default(true).notNull(),
  alertThreshold: integer("alertThreshold"), // % de variação para alertar (em centésimos)
  
  // Tesouro Direto específico
  treasuryDirectCode: varchar("treasuryDirectCode", { length: 100 }), // Código do título (ex: "SELIC_2031")
  treasuryDirectCategory: varchar("treasuryDirectCategory", { length: 50 }), // Categoria (SELIC, IPCA, EDUCAC, RENDA, PREFIXADO)
  treasuryDirectProfitability: varchar("treasuryDirectProfitability", { length: 100 }), // Rentabilidade (ex: "SELIC + 0,1025%")
  
  // Metadados
  notes: text("notes"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().notNull(),
});

export type Investment = typeof investments.$inferSelect;
export type InsertInvestment = typeof investments.$inferInsert;

/**
 * Investment History table - Histórico diário de preços
 */
export const investmentHistory = pgTable("investment_history", {
  id: serial("id").primaryKey(),
  investmentId: integer("investmentId").notNull(),
  
  // Snapshot diário
  date: timestamp("date").notNull(),
  price: integer("price").notNull(), // Preço em centavos
  amount: integer("amount").notNull(), // Valor total em centavos
  profitLoss: integer("profitLoss"), // Lucro/Prejuízo em centavos
  profitLossPercent: integer("profitLossPercent"), // Em centésimos de %
  
  // Metadados
  source: priceSourceEnum("source").default("WEB_SCRAPING").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type InvestmentHistory = typeof investmentHistory.$inferSelect;
export type InsertInvestmentHistory = typeof investmentHistory.$inferInsert;

/**
 * Investment Transactions table - Transações de investimentos
 */
export const investmentTransactions = pgTable("investment_transactions", {
  id: serial("id").primaryKey(),
  investmentId: integer("investmentId").notNull(),
  
  // Transação
  type: investmentTransactionTypeEnum("type").notNull(),
  date: timestamp("date").notNull(),
  quantity: integer("quantity"), // Quantidade em milésimos
  price: integer("price"), // Preço unitário em centavos
  amount: integer("amount").notNull(), // Valor total em centavos
  fees: integer("fees").default(0).notNull(), // Taxas em centavos
  
  // Descrição
  description: text("description"),
  
  // Metadados
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type InvestmentTransaction = typeof investmentTransactions.$inferSelect;
export type InsertInvestmentTransaction = typeof investmentTransactions.$inferInsert;


/**
 * Treasury Selic table - Tesouro Selic investments
 */
export const treasurySelic = pgTable("treasury_selic", {
  id: serial("id").primaryKey(),
  entityId: integer("entityId").notNull().references(() => entities.id, { onDelete: "cascade" }),
  quantity: varchar("quantity", { length: 50 }).notNull(), // Decimal string (ex: "2.86")
  initialPrice: integer("initialPrice").notNull(), // Preço inicial em centavos
  currentPrice: integer("currentPrice").notNull(), // Preço atual em centavos
  lastUpdated: timestamp("lastUpdated").defaultNow().notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().notNull(),
});

export type TreasurySelic = typeof treasurySelic.$inferSelect;
export type InsertTreasurySelic = typeof treasurySelic.$inferInsert;

/**
 * Treasury Direct Titles Cache - Cache de títulos do Tesouro Direto
 * Atualizado diariamente via cron job
 */
export const treasuryDirectTitlesCache = pgTable("treasury_direct_titles_cache", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 255 }).notNull(), // Ex: "Tesouro Selic 2031"
  category: varchar("category", { length: 50 }).notNull(), // Ex: "SELIC", "IPCA", "EDUCAC", "RENDA", "PREFIXADO"
  code: varchar("code", { length: 100 }).unique().notNull(), // Código único (ex: "SELIC_2031")
  profitability: varchar("profitability", { length: 100 }).notNull(), // Ex: "SELIC + 0,1025%"
  unitaryPrice: integer("unitaryPrice").notNull(), // Preço unitário em centavos
  minimumInvestment: integer("minimumInvestment").notNull(), // Investimento mínimo em centavos
  maturityDate: varchar("maturityDate", { length: 20 }).notNull(), // Data de vencimento (ISO format)
  lastUpdated: timestamp("lastUpdated").defaultNow().notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type TreasuryDirectTitleCache = typeof treasuryDirectTitlesCache.$inferSelect;
export type InsertTreasuryDirectTitleCache = typeof treasuryDirectTitlesCache.$inferInsert;


// User Passwords table
export const userPasswords = pgTable("user_passwords", {
  id: serial("id").primaryKey(),
  userId: integer("userId").notNull().unique().references(() => users.id, { onDelete: "cascade" }),
  passwordHash: varchar("passwordHash", { length: 255 }).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().notNull(),
});

export type UserPassword = typeof userPasswords.$inferSelect;
export type InsertUserPassword = typeof userPasswords.$inferInsert;


/**
 * Rental Status enum
 */
export const rentalStatusEnum = pgEnum("rental_status", ["BLOCKED", "RESERVED_AIRBNB", "RESERVED_DIRECT", "AVAILABLE"]);
export const rentalSourceEnum = pgEnum("rental_source", ["AIRBNB", "DIRECT", "BLOCKED"]);

/**
 * Rentals table - Reservas e bloqueios de temporada
 */
export const rentals = pgTable("rentals", {
  id: serial("id").primaryKey(),
  entityId: integer("entityId").notNull().references(() => entities.id, { onDelete: "cascade" }),
  userId: integer("userId").notNull(),
  
  // Período
  startDate: timestamp("startDate").notNull(),
  endDate: timestamp("endDate").notNull(),
  
  // Informações da reserva
  source: rentalSourceEnum("source").notNull(),
  status: rentalStatusEnum("status").default("AVAILABLE").notNull(),
  
  // Hóspede (para reservas diretas)
  guestName: varchar("guestName", { length: 255 }),
  guestEmail: varchar("guestEmail", { length: 320 }),
  guestPhone: varchar("guestPhone", { length: 20 }),
  
  // Valores
  dailyRate: integer("dailyRate"),
  totalAmount: integer("totalAmount"),
  
  // Horários
  checkInTime: varchar("checkInTime", { length: 5 }),
  checkOutTime: varchar("checkOutTime", { length: 5 }),
  
  // Notas e observações
  notes: text("notes"),
  specialRequests: text("specialRequests"),
  
  // Número de hóspedes
  numberOfGuests: integer("numberOfGuests").default(1),
  
  // Taxa extra
  extraFeeType: varchar("extraFeeType", { length: 50 }), // IMPOSTO, TAXA_PET, LIMPEZA
  extraFeeAmount: integer("extraFeeAmount"),
  
  // Data de competência
  competencyDate: varchar("competencyDate", { length: 20 }).default("CHECK_IN"), // CHECK_IN ou CHECK_OUT
  
  // Documentos anexados (JSON array de IDs de attachments)
  attachmentIds: text("attachmentIds"),
  
  // Integração Airbnb (fase 2)
  airbnbListingId: varchar("airbnbListingId", { length: 255 }),
  airbnbReservationId: varchar("airbnbReservationId", { length: 255 }).unique(),
  airbnbSyncedAt: timestamp("airbnbSyncedAt"),
  
  // Metadados
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().notNull(),
});

export type Rental = typeof rentals.$inferSelect;
export type InsertRental = typeof rentals.$inferInsert;

/**
 * Rental Attachments table - Documentos anexados às reservas
 */
export const rentalAttachments = pgTable("rental_attachments", {
  id: serial("id").primaryKey(),
  rentalId: integer("rentalId").notNull().references(() => rentals.id, { onDelete: "cascade" }),
  filename: varchar("filename", { length: 255 }).notNull(),
  blobUrl: text("blobUrl").notNull(), // Vercel Blob URL
  fileSize: integer("fileSize").notNull(), // Size in bytes
  mimeType: varchar("mimeType", { length: 127 }).notNull(),
  type: attachmentTypeEnum("type").default("DOCUMENTOS").notNull(), // NOTA_FISCAL, DOCUMENTOS, BOLETO, COMPROVANTE_PAGAMENTO
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type RentalAttachment = typeof rentalAttachments.$inferSelect;
export type InsertRentalAttachment = typeof rentalAttachments.$inferInsert;

/**
 * Rental Configuration table - Configurações do módulo de locação
 */
export const rentalConfigs = pgTable("rental_configs", {
  id: serial("id").primaryKey(),
  entityId: integer("entityId").notNull().unique().references(() => entities.id, { onDelete: "cascade" }),
  userId: integer("userId").notNull(),
  
  // Configurações gerais
  defaultCheckInTime: varchar("defaultCheckInTime", { length: 5 }).default("14:00"),
  defaultCheckOutTime: varchar("defaultCheckOutTime", { length: 5 }).default("11:00"),
  
  // Integração Airbnb (fase 2)
  airbnbApiKey: varchar("airbnbApiKey", { length: 255 }),
  airbnbListingIds: text("airbnbListingIds"),
  airbnbSyncEnabled: boolean("airbnbSyncEnabled").default(false),
  airbnbLastSync: timestamp("airbnbLastSync"),
  airbnbWebhookSecret: varchar("airbnbWebhookSecret", { length: 255 }),
  
  // Metadados
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().notNull(),
});

export type RentalConfig = typeof rentalConfigs.$inferSelect;
export type InsertRentalConfig = typeof rentalConfigs.$inferInsert;

/**
 * Rental Sync Logs table - Logs de sincronização com Airbnb (fase 2)
 */
export const rentalSyncLogs = pgTable("rental_sync_logs", {
  id: serial("id").primaryKey(),
  entityId: integer("entityId").notNull().references(() => entities.id, { onDelete: "cascade" }),
  userId: integer("userId").notNull(),
  
  // Informações da sincronização
  syncType: varchar("syncType", { length: 50 }).notNull(),
  status: varchar("status", { length: 50 }).notNull(),
  message: text("message"),
  
  // Detalhes
  itemsSynced: integer("itemsSynced").default(0),
  itemsFailed: integer("itemsFailed").default(0),
  
  // Metadados
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type RentalSyncLog = typeof rentalSyncLogs.$inferSelect;
export type InsertRentalSyncLog = typeof rentalSyncLogs.$inferInsert;


/**
 * Task Priority enum
 */
export const taskPriorityEnum = pgEnum("task_priority", ["LOW", "MEDIUM", "HIGH"]);

/**
 * Task Status enum
 */
export const taskStatusEnum = pgEnum("task_status", ["PENDING", "IN_PROGRESS", "COMPLETED", "CANCELLED"]);

/**
 * Tasks table - Tarefas e compromissos por entidade
 */
export const tasks = pgTable("tasks", {
  id: serial("id").primaryKey(),
  organizationId: integer("organizationId").references(() => organizations.id, { onDelete: "cascade" }), // Multi-tenancy
  userId: integer("userId").notNull(),
  entityId: integer("entityId").references(() => entities.id, { onDelete: "cascade" }),
  transactionId: integer("transactionId").references(() => transactions.id, { onDelete: "cascade" }), // Relacionamento com transação
  
  // Informações da tarefa
  title: varchar("title", { length: 255 }).notNull(),
  description: text("description"),
  
  // Data e hora
  dueDate: timestamp("dueDate").notNull(),
  dueTime: varchar("dueTime", { length: 5 }), // Formato HH:MM
  endDate: timestamp("endDate"), // Para eventos com duração
  endTime: varchar("endTime", { length: 5 }), // Formato HH:MM
  allDay: boolean("allDay").default(false).notNull(),
  
  // Status e prioridade
  priority: taskPriorityEnum("priority").default("MEDIUM").notNull(),
  status: taskStatusEnum("status").default("PENDING").notNull(),
  
  // Recorrência
  isRecurring: boolean("isRecurring").default(false).notNull(),
  recurrencePattern: text("recurrencePattern"), // JSON: { frequency: 'daily'|'weekly'|'monthly'|'yearly', interval: number, endDate?: string }
  parentTaskId: integer("parentTaskId"), // Para tarefas recorrentes
  
  // Cor personalizada (opcional)
  color: varchar("color", { length: 7 }),
  
  // Lembrete
  reminderMinutes: integer("reminderMinutes"), // Minutos antes para lembrar

  // Checklist de ações (JSON string): [{ id, text, done }]. Ao completar 100%,
  // a tarefa é concluída automaticamente.
  checklist: text("checklist"),

  // Google Calendar sync
  googleCalendarEventId: varchar("googleCalendarEventId", { length: 255 }), // ID do evento no Google Calendar
  
  // Metadados
  completedAt: timestamp("completedAt"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().notNull(),
});

export type Task = typeof tasks.$inferSelect;
export type InsertTask = typeof tasks.$inferInsert;

// ─────────────────────────────────────────────────────────────────────────────
// ENTITY SHARING — Compartilhamento de entidades com roles
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Roles para membros de uma entidade compartilhada.
 * - VIEWER: apenas visualiza dados e baixa arquivos
 * - EDITOR: visualiza + cria/edita transações e categorias
 * - ADMIN:  tudo do EDITOR + deleta registros
 */
export const entityMemberRoleEnum = pgEnum("entity_member_role", ["VIEWER", "EDITOR", "ADMIN"]);

/**
 * Status de um convite para uma entidade.
 */
export const inviteStatusEnum = pgEnum("invite_status", ["PENDING", "ACCEPTED", "REJECTED", "EXPIRED"]);

/**
 * Membros de uma entidade — usuários que receberam acesso compartilhado.
 * O dono da entidade (userId na tabela entities) não aparece aqui.
 */
export const entityMembers = pgTable("entity_members", {
  id: serial("id").primaryKey(),
  entityId: integer("entityId").notNull().references(() => entities.id, { onDelete: "cascade" }),
  userId: integer("userId").notNull().references(() => users.id, { onDelete: "cascade" }),
  role: entityMemberRoleEnum("role").notNull().default("VIEWER"),
  invitedBy: integer("invitedBy").notNull().references(() => users.id, { onDelete: "cascade" }),
  joinedAt: timestamp("joinedAt").defaultNow().notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});
export type EntityMember = typeof entityMembers.$inferSelect;
export type InsertEntityMember = typeof entityMembers.$inferInsert;

/**
 * Convites para acesso a uma entidade.
 * O token é um UUID gerado no servidor e enviado via link de convite.
 */
export const entityInvites = pgTable("entity_invites", {
  id: serial("id").primaryKey(),
  entityId: integer("entityId").notNull().references(() => entities.id, { onDelete: "cascade" }),
  invitedBy: integer("invitedBy").notNull().references(() => users.id, { onDelete: "cascade" }),
  email: varchar("email", { length: 320 }), // Email do convidado (opcional, para referência)
  role: entityMemberRoleEnum("role").notNull().default("VIEWER"),
  token: varchar("token", { length: 128 }).notNull().unique(), // Token único para o link de convite
  status: inviteStatusEnum("status").notNull().default("PENDING"),
  expiresAt: timestamp("expiresAt").notNull(), // Convite expira em 7 dias
  acceptedAt: timestamp("acceptedAt"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});
export type EntityInvite = typeof entityInvites.$inferSelect;
export type InsertEntityInvite = typeof entityInvites.$inferInsert;

/**
 * Tokens de verificação de e-mail para o fluxo de registro self-service.
 * Cada registro representa um token enviado ao usuário para confirmar o e-mail.
 * Um usuário pode ter múltiplos tokens (ex: reenvio), mas basta um com verifiedAt preenchido.
 * IMPORTANTE: Esta tabela é gerenciada pelo schema drizzle para evitar que o
 * `drizzle-kit push` a drope a cada deploy (tabelas fora do schema são removidas).
 */
export const emailVerifications = pgTable("email_verifications", {
  id: serial("id").primaryKey(),
  userId: integer("userId").notNull().references(() => users.id, { onDelete: "cascade" }),
  // Nota: a constraint UNIQUE no banco foi criada com nome 'email_verifications_token_key'
  // (padrão PostgreSQL). Não usar .unique() aqui para evitar que o drizzle tente
  // recriar com nome 'email_verifications_token_unique', o que causaria truncate da tabela.
  token: varchar("token", { length: 128 }).notNull(),
  expiresAt: timestamp("expiresAt").notNull(),
  verifiedAt: timestamp("verifiedAt"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});
export type EmailVerification = typeof emailVerifications.$inferSelect;
export type InsertEmailVerification = typeof emailVerifications.$inferInsert;

export const passwordResetTokens = pgTable("password_reset_tokens", {
  id: serial("id").primaryKey(),
  userId: integer("userId").notNull().references(() => users.id, { onDelete: "cascade" }),
  token: varchar("token", { length: 128 }).notNull(),
  expiresAt: timestamp("expiresAt").notNull(),
  usedAt: timestamp("usedAt"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});
export type PasswordResetToken = typeof passwordResetTokens.$inferSelect;

// =============================================================================
// OFX IMPORT TABLES - Importação de extratos bancários
// =============================================================================

/**
 * Status de uma importação OFX.
 */
export const ofxImportStatusEnum = pgEnum("ofx_import_status", ["PENDING", "PROCESSING", "COMPLETED", "FAILED"]);

/**
 * Status de conciliação de uma transação importada do OFX.
 */
export const ofxTransactionStatusEnum = pgEnum("ofx_transaction_status", [
  "PENDING_REVIEW",   // Aguardando revisão do usuário
  "MATCHED",          // Conciliada com transação existente
  "IMPORTED",         // Importada como nova transação
  "IGNORED",          // Ignorada pelo usuário (duplicata confirmada)
]);

/**
 * Importações de extrato OFX — cada upload gera um registro aqui.
 */
export const ofxImports = pgTable("ofx_imports", {
  id: serial("id").primaryKey(),
  organizationId: integer("organizationId").references(() => organizations.id, { onDelete: "cascade" }),
  entityId: integer("entityId").notNull(),
  bankAccountId: integer("bankAccountId").notNull().references(() => bankAccounts.id, { onDelete: "cascade" }),
  userId: integer("userId").notNull().references(() => users.id, { onDelete: "cascade" }),
  filename: varchar("filename", { length: 255 }).notNull(),
  status: ofxImportStatusEnum("status").default("PENDING").notNull(),
  totalTransactions: integer("totalTransactions").default(0).notNull(),
  importedCount: integer("importedCount").default(0).notNull(),
  matchedCount: integer("matchedCount").default(0).notNull(),
  ignoredCount: integer("ignoredCount").default(0).notNull(),
  // Período do extrato
  startDate: timestamp("startDate"),
  endDate: timestamp("endDate"),
  // Saldo do extrato (informado pelo banco no OFX)
  ledgerBalance: integer("ledgerBalance"),   // em centavos
  availableBalance: integer("availableBalance"), // em centavos
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().notNull(),
});
export type OfxImport = typeof ofxImports.$inferSelect;
export type InsertOfxImport = typeof ofxImports.$inferInsert;

/**
 * Transações individuais extraídas de um arquivo OFX.
 * Cada linha do extrato bancário vira um registro aqui antes de ser conciliada.
 */
export const ofxTransactions = pgTable("ofx_transactions", {
  id: serial("id").primaryKey(),
  importId: integer("importId").notNull().references(() => ofxImports.id, { onDelete: "cascade" }),
  bankAccountId: integer("bankAccountId").notNull().references(() => bankAccounts.id, { onDelete: "cascade" }),
  // Dados originais do OFX
  ofxId: varchar("ofxId", { length: 255 }).notNull(), // FITID do OFX — identificador único do banco
  type: transactionTypeEnum("type").notNull(),         // INCOME ou EXPENSE
  amount: integer("amount").notNull(),                 // em centavos (sempre positivo)
  date: timestamp("date").notNull(),
  description: text("description").notNull(),          // MEMO ou NAME do OFX
  memo: text("memo"),                                  // campo MEMO original
  // Conciliação
  status: ofxTransactionStatusEnum("status").default("PENDING_REVIEW").notNull(),
  matchedTransactionId: integer("matchedTransactionId"),   // ID da transação existente conciliada
  importedTransactionId: integer("importedTransactionId"), // ID da transação criada pela importação
  suggestedCategoryId: integer("suggestedCategoryId"),     // Sugestão de categoria (futura IA)
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().notNull(),
});
export type OfxTransaction = typeof ofxTransactions.$inferSelect;
export type InsertOfxTransaction = typeof ofxTransactions.$inferInsert;


// ─────────────────────────────────────────────────────────────────────────────
// MÓDULO DE CARTÃO DE CRÉDITO
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Enum para bandeiras de cartão de crédito
 */
export const cardBrandEnum = pgEnum("card_brand", [
  "VISA",
  "MASTERCARD",
  "ELO",
  "AMERICAN_EXPRESS",
  "HIPERCARD",
  "OTHER",
]);

/**
 * Enum para status de fatura
 */
export const invoiceStatusEnum = pgEnum("invoice_status", [
  "OPEN",
  "CLOSED",
  "PAID",
]);

/**
 * Cartões de Crédito — um por entidade/usuário
 */
export const creditCards = pgTable("credit_cards", {
  id: serial("id").primaryKey(),
  organizationId: integer("organizationId").references(() => organizations.id, { onDelete: "cascade" }),
  userId: integer("userId").notNull(),
  entityId: integer("entityId").notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  brand: cardBrandEnum("brand").default("OTHER").notNull(),
  lastFourDigits: varchar("lastFourDigits", { length: 4 }),
  // Categoria (geralmente pai, ex: "Cartão de Crédito") atribuída ao cartão
  // como um todo — permite relatórios de gasto por cartão sem alterar a
  // categoria individual de cada transação.
  categoryId: integer("categoryId"),
  creditLimit: integer("creditLimit").default(0).notNull(),
  closingDay: integer("closingDay").default(1).notNull(),
  dueDay: integer("dueDay").default(10).notNull(),
  color: varchar("color", { length: 7 }).default("#7C3AED"),
  isActive: boolean("isActive").default(true).notNull(),
  isDefault: boolean("isDefault").default(false).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().notNull(),
});
export type CreditCard = typeof creditCards.$inferSelect;
export type InsertCreditCard = typeof creditCards.$inferInsert;

/**
 * Faturas de Cartão de Crédito — uma por mês por cartão
 */
export const creditCardInvoices = pgTable("credit_card_invoices", {
  id: serial("id").primaryKey(),
  creditCardId: integer("creditCardId").notNull().references(() => creditCards.id, { onDelete: "cascade" }),
  month: integer("month").notNull(),
  year: integer("year").notNull(),
  status: invoiceStatusEnum("status").default("OPEN").notNull(),
  totalAmount: integer("totalAmount").default(0).notNull(),
  invoiceTotal: integer("invoiceTotal"),
  dueDate: timestamp("dueDate"),
  paidAt: timestamp("paidAt"),
  paidFromAccountId: integer("paidFromAccountId"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().notNull(),
});
export type CreditCardInvoice = typeof creditCardInvoices.$inferSelect;
export type InsertCreditCardInvoice = typeof creditCardInvoices.$inferInsert;

/**
 * Invoice Attachment Type Enum
 */
export const invoiceAttachmentTypeEnum = pgEnum("invoice_attachment_type", ["NOTA_FISCAL", "DOCUMENTOS", "BOLETO", "COMPROVANTE_PAGAMENTO"]);

/**
 * Credit Card Invoice Attachments - Comprovantes e faturas PDF vinculados a uma fatura de cartão
 */
export const creditCardInvoiceAttachments = pgTable("credit_card_invoice_attachments", {
  id: serial("id").primaryKey(),
  invoiceId: integer("invoiceId").notNull().references(() => creditCardInvoices.id, { onDelete: "cascade" }),
  filename: varchar("filename", { length: 255 }).notNull(),
  blobUrl: text("blobUrl").notNull(),
  fileSize: integer("fileSize").notNull(),
  mimeType: varchar("mimeType", { length: 127 }).notNull(),
  type: invoiceAttachmentTypeEnum("type").default("DOCUMENTOS").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});
export type CreditCardInvoiceAttachment = typeof creditCardInvoiceAttachments.$inferSelect;
export type InsertCreditCardInvoiceAttachment = typeof creditCardInvoiceAttachments.$inferInsert;

// ─── Notificações push (PWA) ──────────────────────────────────────────────

/**
 * Push Subscriptions - um registro por aparelho/navegador inscrito
 */
export const pushSubscriptions = pgTable("push_subscriptions", {
  id: serial("id").primaryKey(),
  userId: integer("userId").notNull().references(() => users.id, { onDelete: "cascade" }),
  endpoint: text("endpoint").notNull().unique(),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  userAgent: varchar("userAgent", { length: 512 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  lastSuccessAt: timestamp("lastSuccessAt"),
});
export type PushSubscriptionRow = typeof pushSubscriptions.$inferSelect;

/**
 * Notification Preferences - quais avisos receber e de quais entidades (JSON)
 */
export const notificationPreferences = pgTable("notification_preferences", {
  userId: integer("userId").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  settings: text("settings").notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().notNull(),
});

/**
 * Notification Log - evita enviar o mesmo aviso duas vezes (userId + dedupeKey)
 */
export const notificationLog = pgTable("notification_log", {
  id: serial("id").primaryKey(),
  userId: integer("userId").notNull().references(() => users.id, { onDelete: "cascade" }),
  dedupeKey: varchar("dedupeKey", { length: 255 }).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
}, (t) => ({
  userKeyUnique: uniqueIndex("notification_log_user_key_uidx").on(t.userId, t.dedupeKey),
}));

/**
 * App Settings - chave/valor de configuração do servidor (ex.: chaves VAPID geradas)
 */
export const appSettings = pgTable("app_settings", {
  key: varchar("key", { length: 100 }).primaryKey(),
  value: text("value").notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().notNull(),
});

/**
 * WebAuthn Credentials - Face ID / digital para desbloquear o app no aparelho
 */
export const webauthnCredentials = pgTable("webauthn_credentials", {
  id: serial("id").primaryKey(),
  userId: integer("userId").notNull().references(() => users.id, { onDelete: "cascade" }),
  credentialId: text("credentialId").notNull().unique(), // base64url
  publicKey: text("publicKey").notNull(), // base64url (COSE)
  counter: integer("counter").default(0).notNull(),
  transports: text("transports"), // JSON array
  deviceName: varchar("deviceName", { length: 255 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  lastUsedAt: timestamp("lastUsedAt"),
});
