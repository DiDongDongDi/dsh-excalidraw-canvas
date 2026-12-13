import { diagramExamples } from './diagram-examples.js'

// Keep the editable data in sync with the preview without exposing layout JSON in chat.
function promptRows(id, { layout, nodes, groups }) {
  if (id === 'architecture') {
    const names = new Map(nodes.map(n => [n.id, n.label]))
    return groups.map(g => [g.label, g.children.map(key => names.get(key)).join(', ')])
  }
  switch (layout) {
    case 'funnel':
    case 'pyramid':
      return nodes.map(n => [n.label, n.description])
    case 'gantt':
      return nodes.map(n => [n.label, n.start === n.end ? n.start : n.start + ' – ' + n.end])
    case 'er':
      return nodes.map(n => [n.label, n.fields.map(f => [f.name, f.type, f.key].filter(Boolean).join(' ')).join(', ')])
    case 'class':
      return nodes.map(n => [n.label, [...(n.attributes ?? []), ...(n.methods ?? [])].join(', ')])
    default:
      return []
  }
}

// Only bundled templates supply executable layout inputs. Image feeds stay image-only.
export function diagramTemplates(lang = 'zh') {
  const l = (zh, en) => lang.startsWith('zh') ? zh : en
  const node = (id, zh, en, color, extra) => ({ id, label: l(zh, en), color, ...extra })
  const edge = (from, to, zh, en, extra) => ({ from, to, label: l(zh, en), ...extra })
  function template(id, title, category, prompt, layout, nodes, edges, options = {}) {
    return entry(id, title, category, prompt, { layout, nodes, edges, style: 'clean', ...options })
  }
  function entry(id, title, category, brief, diagramSpec) {
    const { layout } = diagramSpec
    const intro = l(
      `请新建一张 Excalidraw 画布，绘制主题为「${title}」的${category}，保留可单独编辑的图形和文字。`,
      `On a new Excalidraw canvas, draw “${title}” (${category}). Keep shapes and text individually editable.`,
    )
    const rows = promptRows(id, diagramSpec).map(([name, value]) => `• ${name} — ${value}`)
    const prompt = [intro, brief, rows.join('\n')].filter(Boolean).join('\n\n')
    return {
      id: 'diagrams/' + id, title, category, prompt, source: 'DSH',
      tags: ['Diagrams', '图表', category, layout], topics: [], styles: [], scenes: [],
      variants: [], recommended: [], verifiedModels: [],
      diagramSpec,
    }
  }
  return [
    template('store', l('商城服务架构', 'Store services'), l('架构图', 'Architecture'),
      l('从左到右排成四列。网页商城和移动端共用一个 API 网关。网关分两路，上方的商品服务连接商品缓存，下方的订单服务连接订单库。入口用蓝色，网关用紫色，两条服务链上下对齐。',
        'Use four columns from left to right. Connect Web and Mobile to one API gateway. Split into two parallel paths, Catalog → Cache above and Orders → Order DB below. Color the clients blue and the gateway violet.'), 'flow',
      [node('web','网页商城','Web','blue'), node('app','移动端','Mobile','blue'),
        node('api','API 网关','Gateway','violet'), node('catalog','商品服务','Catalog','teal'),
        node('orders','订单服务','Orders','teal'), node('cache','商品缓存','Cache','yellow'),
        node('db','订单库','Order DB','orange')],
      [edge('web','api'),edge('app','api'),edge('api','catalog'),edge('api','orders'),edge('catalog','cache'),edge('orders','db')], { direction:'LR' }),
    template('review', l('报销审批', 'Expense approval'), l('流程图', 'Flowchart'),
      l('从上往下画。提交报销后，用黄色菱形判断「凭证齐全？」。标「是」的箭头指向审批通过，再连接财务付款。标「否」的箭头指向橙色的退回补充节点。把分支文字放在对应的连线上。',
        'Start with Submit claim at the top. Use a yellow diamond labeled “Complete?” for the receipt check. Route Yes to Approve and then Pay. Route No to an orange Return claim box. Label the arrows directly.'), 'flow',
      [node('request','提交报销','Submit claim','blue'), node('check','凭证齐全？','Complete?','yellow',{ shape:'diamond', width:290, height:132 }),
        node('approve','审批通过','Approve','teal'), node('return','退回补充','Return claim','orange'), node('pay','财务付款','Pay','green')],
      [edge('request','check'),edge('check','approve','是','Yes'),edge('check','return','否','No'),edge('approve','pay')]),
    template('login', l('验证码登录', 'Sign in with a code'), l('时序图', 'Sequence'),
      l('从左到右放置用户、应用、认证服务三条生命线。用户向应用输入手机号，应用向认证服务请求验证码，认证服务直接向用户发送短信。用户再向应用输入验证码，应用请求校验，认证服务用虚线箭头向应用返回令牌。',
        'Place User, App and Auth lifelines from left to right. The user enters a phone number in the app. The app requests a code from Auth, which sends an SMS to the user. The user enters the code in the app. The app calls Auth to verify it. Return the token to the app with a dashed arrow.'), 'sequence',
      [node('user','用户','User','blue'),node('app','应用','App','violet'),node('auth','认证服务','Auth','green')],
      [edge('user','app','输入手机号','Enter phone'), edge('app','auth','请求验证码','Request code'),
        edge('auth','user','发送短信','Send SMS'),edge('user','app','输入验证码','Enter code'),
        edge('app','auth','校验','Verify'),edge('auth','app','返回令牌','Return token',{ dashed:true })]),
    template('launch', l('新品发布计划', 'Product launch'), l('思维导图', 'Mind map'),
      l('以「新品发布」为中心，向两侧展开目标用户、内容、渠道、复盘四条分支，每条用一种颜色。内容下放功能演示和客户故事，复盘下放注册转化和次日留存。子节点沿用父分支的颜色。',
        'Center the map on Launch. Spread Audience, Content, Channels and Review across both sides in four colors. Add Demo and Case study under Content. Add Signups and Retention under Review. Match the color of each child to its branch.'), 'mindmap',
      [node('launch','新品发布','Launch','blue'),node('audience','目标用户','Audience','blue'),node('content','内容','Content','violet'),
        node('channels','渠道','Channels','orange'),node('metrics','复盘','Review','green'),
        node('demo','功能演示','Demo','violet'),node('story','客户故事','Case study','violet'),
        node('signup','注册转化','Signups','green'),node('usage','次日留存','Retention','green')],
      [edge('launch','audience'),edge('launch','content'),edge('launch','channels'),edge('launch','metrics'),
        edge('content','demo'),edge('content','story'),edge('metrics','signup'),edge('metrics','usage')]),
    template('team', l('产品团队分工', 'Product team'), l('组织架构图', 'Org chart'),
      l('用三层树形布局，把产品团队放在顶部。第二层左侧是产品与设计，下接产品经理和体验设计。右侧是研发，下接前端和后端。对齐同级岗位，两组用不同底色。',
        'Build a three-level tree with Product team at the top. Put Product & design on the left with Product and UX below it. Put Engineering on the right above Frontend and Backend. Align peers horizontally and give each branch a distinct color.'), 'tree',
      [node('team','产品团队','Product team','violet'),node('design','产品与设计','Product & design','blue'),node('eng','研发','Engineering','teal'),
        node('pm','产品经理','Product','blue'),node('ux','体验设计','UX','blue'),node('web','前端','Frontend','green'),node('api','后端','Backend','green')],
      [edge('team','design'),edge('team','eng'),edge('design','pm'),edge('design','ux'),edge('eng','web'),edge('eng','api')]),
    template('orders', l('订单数据模型', 'Order schema'), l('实体关系图', 'ER diagram'),
      l('从左到右排列客户、订单、订单明细三张表，分栏展示字段和类型，标注主外键。一个客户可以下多笔订单，每笔订单至少包含一条明细。把基数标在连线两端。',
        'Place Customers, Orders and Line items from left to right. Show field types and mark primary and foreign keys. Each customer can place many orders. Each order contains at least one line item. Show cardinalities on the connectors.'), 'er',
      [node('users','客户','Customers','blue',{fields:[{name:'id',type:'int',key:'PK'},{name:'email',type:'text'}]}),
        node('orders','订单','Orders','violet',{fields:[{name:'id',type:'int',key:'PK'},{name:'user_id',type:'int',key:'FK'},{name:'total',type:'decimal'}]}),
        node('items','订单明细','Line items','green',{fields:[{name:'id',type:'int',key:'PK'},{name:'order_id',type:'int',key:'FK'},{name:'qty',type:'int'}]})],
      [edge('users','orders','下单','Places',{cardinality:'1:N'}),edge('orders','items','包含','Contains',{cardinality:'1:1..N'})],{direction:'LR'}),
    ...diagramExamples(l).map(({ id, category, brief, ...spec }) =>
      entry(id, spec.title, category, brief, spec)),
    template('platform', l('开放平台能力', 'Platform capabilities'), l('放射图', 'Radial'),
      l('将紫色的开放平台放在正中央。把身份认证、文件存储、消息通知、支付结算、数据分析、客户支持均匀排在四周。用六条从中心向外的箭头分别连接服务，外围服务之间留出空隙。',
        'Place a violet Platform node in the center. Space Identity, Storage, Notifications, Payments, Analytics and Support evenly around it. Draw six outward arrows from the hub, leaving space between the services.'), 'radial',
      [node('platform','开放平台','Platform','violet'), node('auth','身份认证','Identity','blue'),
        node('files','文件存储','Storage','teal'), node('messages','消息通知','Notifications','orange'),
        node('payments','支付结算','Payments','green'), node('reports','数据分析','Analytics','blue'),
        node('support','客户支持','Support','yellow')],
      ['auth','files','messages','payments','reports','support'].map(id => edge('platform',id)), { radius:240 }),
    template('milestones', l('产品迭代里程碑', 'Product milestones'), l('时间线', 'Timeline'),
      l('横向绘制一条时间线，依次放置 Q1 原型验证、Q2 内测、Q3 公测、Q4 正式发布。四个节点等距对齐，按时间顺序用向右的箭头串联，用绿色突出正式发布。',
        'Arrange Q1 Prototype, Q2 Alpha, Q3 Beta and Q4 Launch at equal intervals on a horizontal timeline. Link consecutive events with right-facing arrows and highlight Launch in green.'), 'timeline',
      [node('prototype','Q1 原型验证','Q1 Prototype','blue'),node('alpha','Q2 内测','Q2 Alpha','violet'),
        node('beta','Q3 公测','Q3 Beta','orange'),node('launch','Q4 正式发布','Q4 Launch','teal')],
      [edge('prototype','alpha'),edge('alpha','beta'),edge('beta','launch')], { direction:'LR' }),
    template('swot', l('产品 SWOT 分析', 'Product SWOT analysis'), l('矩阵图', 'Matrix'),
      l('用两行两列的矩阵。上排放内部因素，左边绿色写「优势 · 上手快」，右边橙色写「劣势 · 渠道少」。下排放外部因素，左边蓝色写「机会 · 需求增长」，右边红色写「威胁 · 价格战」。四格对齐，文字居中。',
        'Draw a two-by-two matrix. Put internal factors on top, green Strengths (Easy onboarding) on the left and orange Weaknesses (Limited reach) on the right. Below, put blue Opportunities (Rising demand) and red Threats (Price wars). Center each label.'), 'matrix',
      [node('s','优势 · 上手快','Strengths\nEasy onboarding','green'),node('w','劣势 · 渠道少','Weaknesses\nLimited reach','orange'),
        node('o','机会 · 需求增长','Opportunities\nRising demand','blue'),node('t','威胁 · 价格战','Threats\nPrice wars','red')],
      [], { columns:2 }),
  ]
}
