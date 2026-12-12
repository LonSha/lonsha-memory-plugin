# Agent Note: 首次上手引导的自证把 state 当读数自己比自己

Status: implemented

## Problem

L30-FA18（first-run-tour）的内核自证 verify() 有一处静默失效：调用方把一份**裸 state** 同时当读数与状态传进来时
（(K.verify(s.state, s.state))，页面最自然的叫法），读数分支没有把 state 转成读数，于是
「总步数对不上」「done 数对不上」这几条账在拿 state 和自己比——永远平。自证result 'recomputed'、ok=true，
实际上什么都没验。A13/A14 两条判据当场翻红。

第二个问题同源：recomputed 的判据写的是 st.events !== undefined，而 state 一旦构造出来就自带 events 数组
（open 时就写下一条 open 记录）。于是「一步没动」的会话也报 recomputed——明明没有过程可重放，却说「已从头重放过」。

## Decision

一、读数归一：verify() 增加一层兜底，只要传进来的 r 还是裸 state（kind 相同、却没有读数该有的计数字段、也没有 reading），
就走 stateOf(r) 重新量一份读数。绝不拿 state 冒充读数——这是本包的自证底线。

二、recomputed 的唯一判据改成「日志里有没有除 open 之外的动作」。只有 open 记录的会话等于一步没动，
那不是过程，是空壳；步骤动作计数为 0 就只能是 internal。页面据此把文案写成「验不了过程」，不许说成已验过。

三、事件日志显式递送：页面 buildView() 原来只读 env.events，调用方不给就永远停在 internal——等于明明有过程却只说
「账看着平」，把 recomputed 白白丢了。改为调用方不给时回落到会话自带的 events。

## Alternatives considered

想过让 verify() 只接受读数、拒绝 state：那会把「信封与裸 state 都能当 state 传」这条 A17 判据打掉，
六处入口要分两种写法，不是修补是拆契约。

想过用 state.events.length > 0 判 recomputed：不行，open 也算一条，空壳会话仍会过。

## Consequences

A13/A14/A15/B5 转绿，37/37 通过。自证现在真的会拿重放结果和读数对账，伪造 done 清单仍然翻红（A15 依赖这条）。

新增两份产物必须同版登记，否则三张登记面同源判据翻红：
· tests/audit/dead_method_ledger.json（scan_dead_methods 要带 --write 才落盘；头一次跑漏了这个参数，白跑一轮）
· tests/audit/loading_surface_proof.json、state-report.json、extra_js_seam_ledger.tsv、module_consumption_ledger.json
· tests/audit/catalog_reference_consumers.tsv —— 这里发现 L30-FA17 的条目当初也没登记，一并补上。

代价：改动 manifest.extra_js 之后必须重跑这批探针，否则「读数覆盖模块数必须等于 extra_js 长度」会红
（588 !== 590 就是这么来的）。这不是回退，是把「登记面与磁盘同源」这条纪律真的执行出来。

## 顺带修掉的一条自相矛盾断言

B7 原断言要求文案包含「这不是正在第 0 步」，同一条测试里又断言文案不含「正在第 」四个字——
前者必然包含后者，两条永远不可能同时为真。改成查真正要防的形态：空序号（「正在第 步」）、把 null/undefined 当序号、
以及空括号。判据的意图（不许把空指写成第几步）没有放宽。

## 证据范围

定向 28 个 L30 批次、23 个账本消费面、31 个全仓抽样全部通过。未做全量 756 文件跑批
（单次 shell 调用会超时，分片跑过关键簇）。engine-injection-pipeline.js 有一处既有的
 this._injectionBlocksOf is not a function 报错打在 stderr，该文件本次未改动，不归本次负责，也未修。
