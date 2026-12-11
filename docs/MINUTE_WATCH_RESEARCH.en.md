# Minute PCR and GEX: reference review and methodology

[简体中文](MINUTE_WATCH_RESEARCH.md) · [Product Spec](PRODUCT_SPEC.en.md)

Reviewed December10,2026 ET. The [reference Gamma page](https://dingfenghu.com/modules/gamma/) returned a membership gate. No login or bypass was attempted. Its public homepage describes SPX0DTE, full-day replay and a separate trade-flow module; homepage illustrations are labeled examples. Gated algorithms, sampling cadence and SPY+SPX combination rules were not observed or reproduced.

Archive an auditable sequence of cumulative Call/Put counts, actual interval increments, expiration/product coverage, complete0DTE GEX distributions and supplier clocks. Supplier GEX is model output: a change alone cannot identify fresh capital. Cross-check incremental contracts, expiry concentrations, real trade times/premiums/quote direction and subsequently published OI, without claiming dealer inventory or opening/closing intent is known.

The contract-count composite is(Put_SPY+Put_SPX)/(Call_SPY+Call_SPX), alongside separate products. It is neither mean PCR, notional weighting nor a simple sum of GEX. Missing or changed SPX/SPXW coverage prevents comparable minute increments.

Official sources: [chain statistics](https://open.moomoo.com/zh-cn/api/quote/derivatives/quote-option-chain-statistic), [GEX](https://open.moomoo.com/zh-cn/api/quote/derivatives/option-gamma-exposure), [index types](https://open.moomoo.com/zh-cn/api/quote/naming-dictionary), [rate limits](https://open.moomoo.com/zh-cn/api/overview/rate-limit), [OI definitions](https://www.optionseducation.org/referencelibrary/faq/general-information).
