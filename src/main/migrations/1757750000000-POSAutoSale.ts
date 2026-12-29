import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Añade columnas para Venta Automática en el POS a la tabla settings.
 *
 * auto_sale_enabled: Habilita la venta automática al escanear un producto en el POS.
 * auto_sale_payment_method: Método de pago por defecto para venta automática.
 */
export class POSAutoSale1757750000000 implements MigrationInterface {
    name = 'POSAutoSale1757750000000';

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "settings" ADD COLUMN "auto_sale_enabled" boolean NOT NULL DEFAULT 0`);
        await queryRunner.query(`ALTER TABLE "settings" ADD COLUMN "auto_sale_payment_method" text NOT NULL DEFAULT 'transfer'`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "settings" DROP COLUMN "auto_sale_enabled"`);
        await queryRunner.query(`ALTER TABLE "settings" DROP COLUMN "auto_sale_payment_method"`);
    }
}
