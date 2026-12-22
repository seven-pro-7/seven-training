// 微信云开发配置。严禁在此写入任何密钥；用户隔离完全由云函数 OPENID 鉴权保障。
module.exports = {
  enabled: true,
  envId: 'training-d9gvlbjjx56e7d329',
  functionName: 'training-api',
  collections: {
    users: 'users',
    programs: 'training_programs',
    records: 'training_records',
    drafts: 'training_drafts',
    exercises: 'user_exercises'
  },
  avatarDir: 'avatars',
  syncDebounceMs: 600,
  pullCooldownMs: 10000
};
