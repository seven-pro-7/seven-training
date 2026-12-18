// 微信云开发配置。敏感密钥禁止写入此文件；用户隔离完全由云函数 OPENID 鉴权保障。
module.exports = {
  enabled: true,
  envId: 'training-d9gvlbjjx56e7d329',
  functionName: 'training-sync',
  collections: {
    profiles: 'user_profiles',
    records: 'training_records',
    drafts: 'training_drafts'
  },
  syncDebounceMs: 1200,
  pullCooldownMs: 8000
};
