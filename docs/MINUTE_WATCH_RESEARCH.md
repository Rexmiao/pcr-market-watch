# 分钟 PCR 与 GEX：参考站审查与实现口径

[English](MINUTE_WATCH_RESEARCH.en.md) · [产品规格](PRODUCT_SPEC.md)

审查日期：2026-12-10（美东）。[参考站](https://dingfenghu.com/modules/gamma/)直接访问返回会员验证页；没有登录或绕过验证。公开首页介绍SPX 0DTE、整日回放及独立成交流模块，首页图片注明示意。未观察会员算法、采样频率及SPY+SPX合并方法，不声称复制其私有算法。

实现重点是保存可复核的时间序列：累计Call／Put张数、真实区间增量、实际期限覆盖、0DTE GEX完整分布和源更新时间。GEX采用供应商模型，不能单凭曲线变化判断大资金入场。应同时验证新增成交量、期限聚集、真实逐笔时间／成交额／报价方向，之后用实际新发布OI辅助判断，仍不能直接确定做市商库存或开平仓。

SPY+SPX按张数计算(Put_SPY+Put_SPX)/(Call_SPY+Call_SPX)，并列保留两者值。不是PCR均值、金额权重或GEX简单相加。SPX/SPXW产品覆盖缺失或改变时不伪造可比分钟。

v0.2.44标准范围：SPY只纳入明确披露的`SPY`产品，SPX只纳入`SPX`／`SPXW`；额外系列和未披露产品身份的行明确记录为排除项，不混入上述公式，也不由其代码猜测交割或乘数。返回范围完整不等于完整市场覆盖；可比区间还必须核对标准过滤条件及实际纳入的产品／期限。OI不是分钟数据，授权成功或闭市读取成功也不证明开盘后连续采集。接口及验收见[MIN-044](PRODUCT_SPEC.md#v0244-分钟统计的标准产品范围与行情重连)。

官方资料：[链统计](https://open.moomoo.com/zh-cn/api/quote/derivatives/quote-option-chain-statistic)、[GEX](https://open.moomoo.com/zh-cn/api/quote/derivatives/option-gamma-exposure)、[指数类型](https://open.moomoo.com/zh-cn/api/quote/naming-dictionary)、[限流](https://open.moomoo.com/zh-cn/api/overview/rate-limit)、[OI定义](https://www.optionseducation.org/referencelibrary/faq/general-information)。
