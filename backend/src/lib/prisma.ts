import { PrismaClient } from '@prisma/client';

// READER_TEST_DB: tests point the app's client at a throwaway database (the schema's file is the real one).
export const prisma = new PrismaClient(process.env.READER_TEST_DB ? { datasourceUrl: process.env.READER_TEST_DB } : undefined);

export async function disconnectPrisma() {
  await prisma.$disconnect();
}
