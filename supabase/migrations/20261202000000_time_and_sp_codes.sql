-- 流水时间（时分，可空）
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS transaction_time TEXT;

-- 业务员代号（逗号分隔，如 LXD 或 ZQ,HZQ），用于客户代号前缀自动归属
ALTER TABLE salespersons ADD COLUMN IF NOT EXISTS codes TEXT;
