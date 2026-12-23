import { BranchNetworkRecord, CustomColumnDefinition } from "../types/branchNetwork.js";

export const DEFAULT_CUSTOM_COLUMNS: CustomColumnDefinition[] = [
  {
    "id": "branch_code",
    "label": "كود الفرع (Code)",
    "type": "badge",
    "visible": true,
    "isCustom": false
  },
  {
    "id": "city",
    "label": "المدينة (City)",
    "type": "badge",
    "visible": true,
    "isCustom": false
  },
  {
    "id": "district",
    "label": "المنطقة (District)",
    "type": "text",
    "visible": true,
    "isCustom": false
  },
  {
    "id": "address",
    "label": "العنوان (Address)",
    "type": "text",
    "visible": true,
    "isCustom": false
  },
  {
    "id": "sim_number",
    "label": "رقم الهاتف/العقد (SIM No)",
    "type": "text",
    "visible": true,
    "isCustom": false
  },
  {
    "id": "operator",
    "label": "المشغل (Operator)",
    "type": "badge",
    "visible": true,
    "isCustom": false
  },
  {
    "id": "sim_serial",
    "label": "الرقم التسلسلي (SIM ICCID)",
    "type": "text",
    "visible": true,
    "isCustom": false
  },
  {
    "id": "service_number",
    "label": "رقم الخدمة (Service No)",
    "type": "text",
    "visible": true,
    "isCustom": false
  },
  {
    "id": "router_model",
    "label": "موديل الراوتر (Router)",
    "type": "badge",
    "visible": true,
    "isCustom": false
  },
  {
    "id": "vendor",
    "label": "المورد (Vendor)",
    "type": "badge",
    "visible": true,
    "isCustom": false
  },
  {
    "id": "status",
    "label": "الحالة (Status)",
    "type": "badge",
    "visible": true,
    "isCustom": false
  },
  {
    "id": "google_maps",
    "label": "موقع الفرع (Maps)",
    "type": "text",
    "visible": true,
    "isCustom": false
  },
  {
    "id": "actions",
    "label": "إجراءات (Actions)",
    "type": "text",
    "visible": true,
    "isCustom": false
  }
];

export const INITIAL_BRANCH_NETWORK_DATA: BranchNetworkRecord[] = [
  {
    "id": "pha01",
    "branch_code": "PHA-01",
    "name": "Al Mujtama Pharmacy",
    "city": "Jeddah",
    "district": "المحمدية 1",
    "address": "حي المحمدية - شارع امنة بنت وهب",
    "google_maps_url": "https://maps.app.goo.gl/X9u1H1",
    "sim_number": "0599132523",
    "sim_serial": "FIBER",
    "service_number": "—",
    "router_model": "FIBER",
    "operator": "FIBER",
    "vendor": "STC",
    "status": "active",
    "ping_ms": 12.4,
    "custom_fields": {}
  },
  {
    "id": "pha10",
    "branch_code": "PHA-10",
    "name": "Al Mujtama Leading Pharmacy 10",
    "city": "Jeddah",
    "district": "باخشب",
    "address": "حي الفيحاء - شارع باخشب",
    "google_maps_url": "https://maps.app.goo.gl/7XyfQQ",
    "sim_number": "0598955082",
    "sim_serial": "FIBER",
    "service_number": "—",
    "router_model": "FIBER",
    "operator": "FIBER",
    "vendor": "STC",
    "status": "active",
    "ping_ms": 14.1,
    "custom_fields": {}
  },
  {
    "id": "pha13",
    "branch_code": "PHA-13",
    "name": "Al Mujtama Leading Pharmacy 13",
    "city": "Jeddah",
    "district": "الشامل",
    "address": "حي العجيز - طريق الملك فيصل سوبر ماركت الشامل",
    "google_maps_url": "https://maps.app.goo.gl/W5sV1",
    "sim_number": "0598101928",
    "sim_serial": "899660-117002-924704",
    "service_number": "831040593345",
    "router_model": "ZTE",
    "operator": "STC",
    "vendor": "STC",
    "status": "active",
    "ping_ms": 18.2,
    "custom_fields": {}
  },
  {
    "id": "pha15",
    "branch_code": "PHA-15",
    "name": "Al Mujtama Leading Pharmacy 15",
    "city": "Jeddah",
    "district": "التحلية",
    "address": "حي العزيزية - شارع الامير محمد بن عبدالعزيز - شارع التحلية",
    "google_maps_url": "https://maps.app.goo.gl/mqqk6",
    "sim_number": "0555919953",
    "sim_serial": "899660-117002-808556",
    "service_number": "553162954",
    "router_model": "STC",
    "operator": "STC",
    "vendor": "STC",
    "status": "active",
    "ping_ms": 15.6,
    "custom_fields": {}
  },
  {
    "id": "pha17",
    "branch_code": "PHA-17",
    "name": "Al Mujtama Modern Pharmacy 17",
    "city": "Jeddah",
    "district": "النزلة",
    "address": "حي النزلة - شارع حراء بجوار مطعم توش لوش",
    "google_maps_url": "https://maps.app.goo.gl/6p211",
    "sim_number": "0550270762",
    "sim_serial": "FIBER",
    "service_number": "—",
    "router_model": "FIBER",
    "operator": "FIBER",
    "vendor": "STC",
    "status": "active",
    "ping_ms": 13.9,
    "custom_fields": {}
  },
  {
    "id": "pha18",
    "branch_code": "PHA-18",
    "name": "Al Mujtama Leading Pharmacy 18",
    "city": "Jeddah",
    "district": "الفيحاء",
    "address": "حي الصفا - شارع ام القرى",
    "google_maps_url": "https://maps.app.goo.gl/xikJ8",
    "sim_number": "0598252027",
    "sim_serial": "899664-181911-7689712",
    "service_number": "—",
    "router_model": "Mobily",
    "operator": "Mobily",
    "vendor": "Mobily",
    "status": "active",
    "ping_ms": 19.5,
    "custom_fields": {}
  },
  {
    "id": "pha19",
    "branch_code": "PHA-19",
    "name": "Al Mujtama Leading Pharmacy 19",
    "city": "Jeddah",
    "district": "الشرقية",
    "address": "حي الشرقية - شارع التوبة",
    "google_maps_url": "https://maps.app.goo.gl/r6V87",
    "sim_number": "0598105408",
    "sim_serial": "FIBER",
    "service_number": "—",
    "router_model": "FIBER",
    "operator": "FIBER",
    "vendor": "STC",
    "status": "active",
    "ping_ms": 14.8,
    "custom_fields": {}
  },
  {
    "id": "pha20",
    "branch_code": "PHA-20",
    "name": "Al Mujtama Leading Pharmacy 20",
    "city": "Jeddah",
    "district": "بحرة 1",
    "address": "حي ابحر الشمالية - شارع عابر القارات",
    "google_maps_url": "https://maps.app.goo.gl/z5J9K",
    "sim_number": "0598261314",
    "sim_serial": "899660-342224-0577644",
    "service_number": "—",
    "router_model": "ZTE",
    "operator": "Mobily",
    "vendor": "Mobily",
    "status": "active",
    "ping_ms": 21,
    "custom_fields": {}
  },
  {
    "id": "pha22",
    "branch_code": "PHA-22",
    "name": "Al Mujtama Leading Pharmacy 22",
    "city": "Jeddah",
    "district": "ابحر 2",
    "address": "حي الشراع - شارع اسامة عبدالمجيد شبكشي",
    "google_maps_url": "https://maps.app.goo.gl/Zf9P1",
    "sim_number": "0598041479",
    "sim_serial": "899660-342224-0577646",
    "service_number": "—",
    "router_model": "ZTE",
    "operator": "Mobily",
    "vendor": "Mobily",
    "status": "active",
    "ping_ms": 22.3,
    "custom_fields": {}
  },
  {
    "id": "pha23",
    "branch_code": "PHA-23",
    "name": "Al Mujtama Leading Pharmacy 23",
    "city": "Jeddah",
    "district": "بريمان 1",
    "address": "حي بريمان - الشارع العام امتداد مجرى السيل",
    "google_maps_url": "https://maps.app.goo.gl/mS3V7",
    "sim_number": "0598214065",
    "sim_serial": "899660-117003-039665",
    "service_number": "538697155",
    "router_model": "ZTE",
    "operator": "STC",
    "vendor": "STC",
    "status": "active",
    "ping_ms": 17.5,
    "custom_fields": {}
  },
  {
    "id": "pha26",
    "branch_code": "PHA-26",
    "name": "Al Mujtama Leading Pharmacy 26",
    "city": "Jeddah",
    "district": "الادارة (HQ)",
    "address": "حي المحمدية - شارع ابي هيثم الانصاري",
    "google_maps_url": "https://r.page/almujtama",
    "sim_number": "0598083397",
    "sim_serial": "899664-181911-7688172",
    "service_number": "—",
    "router_model": "ZTE",
    "operator": "Mobily",
    "vendor": "Mobily",
    "status": "active",
    "ping_ms": 8.2,
    "custom_fields": {}
  },
  {
    "id": "pha30",
    "branch_code": "PHA-30",
    "name": "Al Mujtama Leading Pharmacy 30",
    "city": "Jeddah",
    "district": "الخمرات 1",
    "address": "حي الحرازات - الشارع العام",
    "google_maps_url": "https://maps.app.goo.gl/5Mmj",
    "sim_number": "0598028676",
    "sim_serial": "899660-117003-039662",
    "service_number": "538627255",
    "router_model": "ZTE",
    "operator": "STC",
    "vendor": "STC",
    "status": "active",
    "ping_ms": 19.8,
    "custom_fields": {}
  },
  {
    "id": "pha31",
    "branch_code": "PHA-31",
    "name": "Al Mujtama Leading Pharmacy 31",
    "city": "Jeddah",
    "district": "المحاميد 2",
    "address": "حي المحاميد - الشارع العام",
    "google_maps_url": "https://maps.app.goo.gl/C3Q1",
    "sim_number": "0598294431",
    "sim_serial": "899664-181911-7663059",
    "service_number": "—",
    "router_model": "HUAWEI",
    "operator": "Mobily",
    "vendor": "Mobily",
    "status": "active",
    "ping_ms": 24.1,
    "custom_fields": {}
  },
  {
    "id": "pha34",
    "branch_code": "PHA-34",
    "name": "Al Mujtama Leading Pharmacy 34",
    "city": "Jeddah",
    "district": "الرزينة",
    "address": "حي المروة - شارع الحيدري",
    "google_maps_url": "https://maps.app.goo.gl/xB5M",
    "sim_number": "0598267837",
    "sim_serial": "FIBER",
    "service_number": "—",
    "router_model": "FIBER",
    "operator": "FIBER",
    "vendor": "STC",
    "status": "active",
    "ping_ms": 13.5,
    "custom_fields": {}
  },
  {
    "id": "pha36",
    "branch_code": "PHA-36",
    "name": "Al Mujtama Leading Pharmacy 36",
    "city": "Madinah",
    "district": "الهجرة",
    "address": "حي الراية - شارع الامير عبد المجيد بن عبد العزيز بجوار مسجد البجيعي",
    "google_maps_url": "https://maps.app.goo.gl/G8V2",
    "sim_number": "0593675106",
    "sim_serial": "FIBER",
    "service_number": "—",
    "router_model": "FIBER",
    "operator": "FIBER",
    "vendor": "STC",
    "status": "active",
    "ping_ms": 16.4,
    "custom_fields": {}
  },
  {
    "id": "pha42",
    "branch_code": "PHA-42",
    "name": "Al Mujtama Leading Pharmacy 42",
    "city": "Jeddah",
    "district": "السليمانية",
    "address": "حي السليمانية - شارع عبد القدوس الانصاري",
    "google_maps_url": "https://maps.app.goo.gl/64C9",
    "sim_number": "0598205427",
    "sim_serial": "899660-117003-041890",
    "service_number": "831040910483",
    "router_model": "HUAWEI",
    "operator": "STC",
    "vendor": "STC",
    "status": "active",
    "ping_ms": 17.1,
    "custom_fields": {}
  },
  {
    "id": "pha47",
    "branch_code": "PHA-47",
    "name": "Al Mujtama Leading Pharmacy 47",
    "city": "Jeddah",
    "district": "حمدانية 1",
    "address": "حي الحمدانية - الشارع العام",
    "google_maps_url": "https://maps.app.goo.gl/vP8",
    "sim_number": "0598015965",
    "sim_serial": "899660-117002-924712",
    "service_number": "831040580688",
    "router_model": "ZTE",
    "operator": "STC",
    "vendor": "STC",
    "status": "active",
    "ping_ms": 18,
    "custom_fields": {}
  },
  {
    "id": "pha48",
    "branch_code": "PHA-48",
    "name": "Al Mujtama Leading Pharmacy 48",
    "city": "Riyadh",
    "district": "النعامة",
    "address": "حي الرمال - شارع جابر الصباح",
    "google_maps_url": "https://maps.app.goo.gl/a8",
    "sim_number": "0595264323",
    "sim_serial": "FIBER",
    "service_number": "—",
    "router_model": "FIBER",
    "operator": "FIBER",
    "vendor": "STC",
    "status": "active",
    "ping_ms": 18.7,
    "custom_fields": {}
  },
  {
    "id": "pha47b",
    "branch_code": "PHA-47B",
    "name": "Al Mujtama Leading Pharmacy 47B",
    "city": "Jeddah",
    "district": "الحمدانية 2",
    "address": "حي الحمدانية - شارع الفلاح",
    "google_maps_url": "https://maps.app.goo.gl/vP9",
    "sim_number": "0598061709",
    "sim_serial": "899660-421401-4481913",
    "service_number": "—",
    "router_model": "RUTX50",
    "operator": "GLOBAL IT",
    "vendor": "Global IT",
    "status": "active",
    "ping_ms": 14.5,
    "custom_fields": {}
  },
  {
    "id": "pha51",
    "branch_code": "PHA-51",
    "name": "Al Mujtama Leading Pharmacy 51",
    "city": "Jeddah",
    "district": "بريمان 2",
    "address": "حي بريمان - جوار سوبر ماركت الراية",
    "google_maps_url": "https://maps.app.goo.gl/BnJ",
    "sim_number": "0598245229",
    "sim_serial": "899660-982411-3646546",
    "service_number": "—",
    "router_model": "ZTE",
    "operator": "Mobily",
    "vendor": "Global IT",
    "status": "active",
    "ping_ms": 20.3,
    "custom_fields": {}
  },
  {
    "id": "pha53",
    "branch_code": "PHA-53",
    "name": "Al Mujtama Leading Pharmacy 53",
    "city": "Jeddah",
    "district": "الشفا",
    "address": "حي الامير عبد المجيد - شارع الامير عبد المجيد العام",
    "google_maps_url": "https://maps.app.goo.gl/r2",
    "sim_number": "0598251993",
    "sim_serial": "899660-129044-183315",
    "service_number": "126140810",
    "router_model": "STC",
    "operator": "STC",
    "vendor": "STC",
    "status": "active",
    "ping_ms": 19.1,
    "custom_fields": {}
  },
  {
    "id": "pha56",
    "branch_code": "PHA-56",
    "name": "Al Mujtama Leading Pharmacy 56",
    "city": "Jeddah",
    "district": "الهدى",
    "address": "حي الهدى (مخطط الطلحاوي) - شارع خبيب بن عدي الانصاري",
    "google_maps_url": "https://maps.app.goo.gl/35",
    "sim_number": "0598179354",
    "sim_serial": "899660-982411-3647322",
    "service_number": "—",
    "router_model": "ZTE",
    "operator": "Mobily",
    "vendor": "Global IT",
    "status": "active",
    "ping_ms": 22,
    "custom_fields": {}
  },
  {
    "id": "pha68",
    "branch_code": "PHA-68",
    "name": "Al Mujtama Leading Pharmacy 68",
    "city": "Jeddah",
    "district": "الفلاح",
    "address": "حي الفلاح - الشارع العام",
    "google_maps_url": "https://maps.app.goo.gl/FL",
    "sim_number": "0598221932",
    "sim_serial": "FIBER",
    "service_number": "—",
    "router_model": "FIBER",
    "operator": "FIBER",
    "vendor": "STC",
    "status": "active",
    "ping_ms": 13.2,
    "custom_fields": {}
  },
  {
    "id": "pha69",
    "branch_code": "PHA-69",
    "name": "Al Mujtama Leading Pharmacy 69",
    "city": "Jeddah",
    "district": "السلطان",
    "address": "حي الرمال - شارع الوليد بن هشام بن معاوية",
    "google_maps_url": "https://maps.app.goo.gl/rf",
    "sim_number": "0591981230",
    "sim_serial": "FIBER",
    "service_number": "—",
    "router_model": "FIBER",
    "operator": "FIBER",
    "vendor": "STC",
    "status": "active",
    "ping_ms": 17.8,
    "custom_fields": {}
  },
  {
    "id": "pha70",
    "branch_code": "PHA-70",
    "name": "Al Mujtama Leading Pharmacy 70",
    "city": "Makkah",
    "district": "الشوقية",
    "address": "حي الشوقية - شارع الشيخ محمد بن جبير - بجوار البيك",
    "google_maps_url": "https://maps.app.goo.gl/g9",
    "sim_number": "0590872742",
    "sim_serial": "FIBER",
    "service_number": "—",
    "router_model": "FIBER",
    "operator": "FIBER",
    "vendor": "STC",
    "status": "active",
    "ping_ms": 12.1,
    "custom_fields": {}
  },
  {
    "id": "pha71",
    "branch_code": "PHA-71",
    "name": "Al Mujtama Leading Pharmacy 71",
    "city": "Taif",
    "district": "النكاسة",
    "address": "حي الرصيفة - شارع الامير عبد الله بن سعود - بجوار مدرسة الرفاعي",
    "google_maps_url": "https://maps.app.goo.gl/j9",
    "sim_number": "0591981134",
    "sim_serial": "FIBER",
    "service_number": "—",
    "router_model": "FIBER",
    "operator": "FIBER",
    "vendor": "STC",
    "status": "active",
    "ping_ms": 13.5,
    "custom_fields": {}
  },
  {
    "id": "pha74",
    "branch_code": "PHA-74",
    "name": "Al Mujtama Leading Pharmacy 74",
    "city": "Makkah",
    "district": "الشرائع 1",
    "address": "حي الشرائع - مخطط الخضراء - شارع الفردوس",
    "google_maps_url": "https://maps.app.goo.gl/vS",
    "sim_number": "0591619645",
    "sim_serial": "FIBER",
    "service_number": "—",
    "router_model": "FIBER",
    "operator": "FIBER",
    "vendor": "STC",
    "status": "active",
    "ping_ms": 14.2,
    "custom_fields": {}
  },
  {
    "id": "pha75",
    "branch_code": "PHA-75",
    "name": "Al Mujtama Leading Pharmacy 75",
    "city": "Makkah",
    "district": "الراشدية 1",
    "address": "حي الراشدية - طريق عرفات الشرائع",
    "google_maps_url": "https://maps.app.goo.gl/vR",
    "sim_number": "0581798027",
    "sim_serial": "FIBER",
    "service_number": "—",
    "router_model": "FIBER",
    "operator": "FIBER",
    "vendor": "STC",
    "status": "active",
    "ping_ms": 14.9,
    "custom_fields": {}
  },
  {
    "id": "pha80",
    "branch_code": "PHA-80",
    "name": "Al Mujtama Leading Pharmacy 80",
    "city": "Makkah",
    "district": "الراشدية 2",
    "address": "حي الراشدية - طريق الراشدية",
    "google_maps_url": "https://maps.app.goo.gl/qd",
    "sim_number": "0598155192",
    "sim_serial": "FIBER",
    "service_number": "—",
    "router_model": "FIBER",
    "operator": "FIBER",
    "vendor": "STC",
    "status": "active",
    "ping_ms": 15.3,
    "custom_fields": {}
  },
  {
    "id": "pha82",
    "branch_code": "PHA-82",
    "name": "Al Mujtama Leading Pharmacy 82",
    "city": "Jeddah",
    "district": "الشوقية 2",
    "address": "حي الشوقية - شارع عبد الله بن العباس",
    "google_maps_url": "https://maps.app.goo.gl/VbMx",
    "sim_number": "0593961230",
    "sim_serial": "899660-342224-2516066",
    "service_number": "—",
    "router_model": "ZTE",
    "operator": "Mobily",
    "vendor": "Mobily",
    "status": "active",
    "ping_ms": 17.6,
    "custom_fields": {}
  },
  {
    "id": "pha85",
    "branch_code": "PHA-85",
    "name": "Al Mujtama Leading Pharmacy 85",
    "city": "Jeddah",
    "district": "ابحر عبد المجيد",
    "address": "حي الياقوت - ابحر الشمالية - شارع الامير عبد المجيد",
    "google_maps_url": "https://maps.app.goo.gl/UAWC",
    "sim_number": "0506230843",
    "sim_serial": "FIBER",
    "service_number": "—",
    "router_model": "FIBER",
    "operator": "FIBER",
    "vendor": "STC",
    "status": "active",
    "ping_ms": 12.8,
    "custom_fields": {}
  },
  {
    "id": "pha86",
    "branch_code": "PHA-86",
    "name": "Al Mujtama Leading Pharmacy 86",
    "city": "Jeddah",
    "district": "الكنار",
    "address": "حي الكسار - شارع الحمدانية العام",
    "google_maps_url": "https://maps.app.goo.gl/FCMf",
    "sim_number": "0591282478",
    "sim_serial": "FIBER",
    "service_number": "—",
    "router_model": "FIBER",
    "operator": "FIBER",
    "vendor": "STC",
    "status": "active",
    "ping_ms": 13,
    "custom_fields": {}
  },
  {
    "id": "pha88",
    "branch_code": "PHA-88",
    "name": "Al Mujtama Leading Pharmacy 88",
    "city": "Madinah",
    "district": "العمري",
    "address": "حي الحمدانية - فندق نسيم ابحر - شارع ام عمار",
    "google_maps_url": "https://maps.app.goo.gl/Kz",
    "sim_number": "0506218842",
    "sim_serial": "899663-362411-8288961",
    "service_number": "—",
    "router_model": "ZTE",
    "operator": "Mobily",
    "vendor": "Global IT",
    "status": "active",
    "ping_ms": 18.9,
    "custom_fields": {}
  },
  {
    "id": "pha90",
    "branch_code": "PHA-90",
    "name": "Al Mujtama Leading Pharmacy 90",
    "city": "Taif",
    "district": "الحلقية 3",
    "address": "حي الحلقة الدقيقة (الروضة) - شارع الحافظ بن حجر",
    "google_maps_url": "https://maps.app.goo.gl/RU",
    "sim_number": "0530755166",
    "sim_serial": "Closed",
    "service_number": "—",
    "router_model": "Other",
    "operator": "FIBER",
    "vendor": "STC",
    "status": "closed",
    "ping_ms": 0,
    "custom_fields": {}
  },
  {
    "id": "pha92",
    "branch_code": "PHA-92",
    "name": "Al Mujtama Leading Pharmacy 92",
    "city": "Taif",
    "district": "الوسام 2",
    "address": "حي الاخياب (مخطط الوسام) - الشارع العام",
    "google_maps_url": "https://maps.app.goo.gl/ntG",
    "sim_number": "0582361281",
    "sim_serial": "899660-133002-953729",
    "service_number": "831047795597",
    "router_model": "ZTE",
    "operator": "STC",
    "vendor": "STC",
    "status": "active",
    "ping_ms": 16.4,
    "custom_fields": {}
  },
  {
    "id": "pha95",
    "branch_code": "PHA-95",
    "name": "Al Mujtama Leading Pharmacy 95",
    "city": "Makkah",
    "district": "الشرائع 2",
    "address": "حي الشرائع - مخطط الخضراء - الشارع العام",
    "google_maps_url": "https://maps.app.goo.gl/tfd1Q",
    "sim_number": "0592147871",
    "sim_serial": "899660-117002-612793",
    "service_number": "831040242021",
    "router_model": "ZTE",
    "operator": "STC",
    "vendor": "STC",
    "status": "active",
    "ping_ms": 15.2,
    "custom_fields": {}
  },
  {
    "id": "pha96",
    "branch_code": "PHA-96",
    "name": "Al Mujtama Al-Museef 1",
    "city": "Sabbar",
    "district": "صعبر",
    "address": "مركز صعبر - طريق رابغ",
    "google_maps_url": "https://maps.app.goo.gl/Ug8w",
    "sim_number": "0581632980",
    "sim_serial": "899660-342224-0491348",
    "service_number": "—",
    "router_model": "ZTE",
    "operator": "Mobily",
    "vendor": "Mobily",
    "status": "active",
    "ping_ms": 26.5,
    "custom_fields": {}
  },
  {
    "id": "pha97",
    "branch_code": "PHA-97",
    "name": "Al Mujtama Leading Pharmacy 97",
    "city": "Jeddah",
    "district": "المحاميد 2",
    "address": "حي المحاميد - طريق المحاميد",
    "google_maps_url": "https://maps.app.goo.gl/wKh18",
    "sim_number": "0598145715",
    "sim_serial": "899660-117002-924706",
    "service_number": "831040589400",
    "router_model": "ZTE",
    "operator": "STC",
    "vendor": "STC",
    "status": "active",
    "ping_ms": 18.3,
    "custom_fields": {}
  },
  {
    "id": "pha98",
    "branch_code": "PHA-98",
    "name": "Al Mujtama Leading Pharmacy 98",
    "city": "KAEC",
    "district": "اعمار 2 (KAEC)",
    "address": "حي المروج - طريق البحر الاحمر - مدينة الملك عبدالله",
    "google_maps_url": "https://maps.app.goo.gl/Cse",
    "sim_number": "0598596964",
    "sim_serial": "899660-117003-039672",
    "service_number": "538603855",
    "router_model": "ZTE",
    "operator": "STC",
    "vendor": "STC",
    "status": "active",
    "ping_ms": 22.4,
    "custom_fields": {}
  },
  {
    "id": "pha99",
    "branch_code": "PHA-99",
    "name": "Al Mujtama Leading Pharmacy 99",
    "city": "Jeddah",
    "district": "رديسون بلو",
    "address": "حي السلامة - شارع قريش - فندق رديسون بلو",
    "google_maps_url": "https://maps.app.goo.gl/pQo",
    "sim_number": "0598643878",
    "sim_serial": "899660-117002-329075",
    "service_number": "831040615391",
    "router_model": "HUAWEI",
    "operator": "STC",
    "vendor": "STC",
    "status": "active",
    "ping_ms": 15.1,
    "custom_fields": {}
  },
  {
    "id": "pha100",
    "branch_code": "PHA-100",
    "name": "Al Mujtama Leading Pharmacy 100",
    "city": "Taif",
    "district": "ذبيعة 1",
    "address": "حي الجال (البيعه) - الشارع العام",
    "google_maps_url": "https://maps.app.goo.gl/fSuW",
    "sim_number": "0592897842",
    "sim_serial": "899660-342224-2516063",
    "service_number": "—",
    "router_model": "ZTE",
    "operator": "Mobily",
    "vendor": "Mobily",
    "status": "active",
    "ping_ms": 17.9,
    "custom_fields": {}
  },
  {
    "id": "pha101",
    "branch_code": "PHA-101",
    "name": "Al Mujtama Leading Pharmacy 101",
    "city": "Taif",
    "district": "الحلقة 4",
    "address": "حي القيم - طريق سليمان الراجحي (الحلقة الغربية)",
    "google_maps_url": "https://maps.app.goo.gl/ISnvT",
    "sim_number": "0581739187",
    "sim_serial": "899660-161003-741661",
    "service_number": "831040812040",
    "router_model": "ZTE",
    "operator": "STC",
    "vendor": "STC",
    "status": "active",
    "ping_ms": 16.8,
    "custom_fields": {}
  },
  {
    "id": "pha107",
    "branch_code": "PHA-107",
    "name": "Al Mujtama Leading Pharmacy 107",
    "city": "Jeddah",
    "district": "صفا 2",
    "address": "حي الصفا - شارع الاجواد",
    "google_maps_url": "https://maps.app.goo.gl/uePQ8",
    "sim_number": "0598296787",
    "sim_serial": "899660-117002-776600",
    "service_number": "831040197162",
    "router_model": "ZTE",
    "operator": "STC",
    "vendor": "STC",
    "status": "active",
    "ping_ms": 14.4,
    "custom_fields": {}
  },
  {
    "id": "pha153",
    "branch_code": "PHA-153",
    "name": "Al Mujtama Jeddah Pharmacy 37",
    "city": "Jeddah",
    "district": "الوفاء",
    "address": "حي الوفاء - طريق عسفان",
    "google_maps_url": "https://maps.app.goo.gl/vn59",
    "sim_number": "0558983507",
    "sim_serial": "899660-982411-3859161",
    "service_number": "—",
    "router_model": "RUTX50",
    "operator": "GLOBAL IT",
    "vendor": "Global IT",
    "status": "active",
    "ping_ms": 13.8,
    "custom_fields": {}
  },
  {
    "id": "pha164",
    "branch_code": "PHA-164",
    "name": "Al Mujtama Leading Pharmacy 164",
    "city": "Jazan",
    "district": "الشاطئ",
    "address": "حي الشاطئ - الكورنيش الشمالي",
    "google_maps_url": "https://maps.app.goo.gl/jz1",
    "sim_number": "0550604810",
    "sim_serial": "899660-173016-653711",
    "service_number": "—",
    "router_model": "RUTX50",
    "operator": "GLOBAL IT",
    "vendor": "Global IT",
    "status": "active",
    "ping_ms": 24.8,
    "custom_fields": {}
  },
  {
    "id": "pha170",
    "branch_code": "PHA-170",
    "name": "Al Mujtama Leading Pharmacy 170",
    "city": "Jeddah",
    "district": "بحرة",
    "address": "بحرة - طريق مكة القديم",
    "google_maps_url": "https://maps.app.goo.gl/bhr",
    "sim_number": "0508967243",
    "sim_serial": "899660-982411-3646655",
    "service_number": "—",
    "router_model": "RUTX50",
    "operator": "GLOBAL IT",
    "vendor": "Global IT",
    "status": "active",
    "ping_ms": 15,
    "custom_fields": {}
  },
  {
    "id": "pha175",
    "branch_code": "PHA-175",
    "name": "Al Mujtama Leading Pharmacy 175",
    "city": "Yanbu",
    "district": "ينبع",
    "address": "حي الجابرية - مقابل مستشفى الهيئة الملكية - ينبع",
    "google_maps_url": "https://maps.app.goo.gl/yn1",
    "sim_number": "0508955866",
    "sim_serial": "FIBER",
    "service_number": "—",
    "router_model": "FIBER",
    "operator": "FIBER",
    "vendor": "STC",
    "status": "active",
    "ping_ms": 21.2,
    "custom_fields": {}
  },
  {
    "id": "pha189",
    "branch_code": "PHA-189",
    "name": "Al Mujtama Leading Pharmacy 189",
    "city": "Jazan",
    "district": "صبيا",
    "address": "شارع الملك عبد الله - صبيا",
    "google_maps_url": "https://maps.app.goo.gl/sby",
    "sim_number": "0553820834",
    "sim_serial": "899660-173016-668152",
    "service_number": "—",
    "router_model": "RUTX50",
    "operator": "GLOBAL IT",
    "vendor": "Global IT",
    "status": "active",
    "ping_ms": 27.2,
    "custom_fields": {}
  },
  {
    "id": "pha190",
    "branch_code": "PHA-190",
    "name": "Al Mujtama Leading Pharmacy 190",
    "city": "Jeddah",
    "district": "جازان",
    "address": "شارع الشيخ عبد العزيز بن باز - الروضة",
    "google_maps_url": "https://maps.app.goo.gl/jz2",
    "sim_number": "0537134794",
    "sim_serial": "899660-117002-613283",
    "service_number": "831041127365",
    "router_model": "ZTE",
    "operator": "STC",
    "vendor": "Zain",
    "status": "active",
    "ping_ms": 25.4,
    "custom_fields": {}
  },
  {
    "id": "pha211",
    "branch_code": "PHA-211",
    "name": "Al Mujtama Leading Pharmacy 211",
    "city": "Taif",
    "district": "الفيصلية/الطائف",
    "address": "حي الفيصلية - طريق السيل - الطائف",
    "google_maps_url": "https://maps.app.goo.gl/tf3",
    "sim_number": "0552940319",
    "sim_serial": "899660-982411-3859143",
    "service_number": "—",
    "router_model": "RUTX50",
    "operator": "GLOBAL IT",
    "vendor": "Global IT",
    "status": "active",
    "ping_ms": 16.9,
    "custom_fields": {}
  },
  {
    "id": "pha219",
    "branch_code": "PHA-219",
    "name": "Al Mujtama Leading Pharmacy 219",
    "city": "Jeddah",
    "district": "الليث",
    "address": "حي القرينية - طريق الليث",
    "google_maps_url": "https://maps.app.goo.gl/ly1",
    "sim_number": "0539798853",
    "sim_serial": "899660-421401-4481905",
    "service_number": "—",
    "router_model": "RUTX50",
    "operator": "GLOBAL IT",
    "vendor": "Global IT",
    "status": "active",
    "ping_ms": 18.4,
    "custom_fields": {}
  },
  {
    "id": "pha222",
    "branch_code": "PHA-222",
    "name": "Al Mujtama Leading Pharmacy 222",
    "city": "Riyadh",
    "district": "النظيم",
    "address": "حي النظيم - طريق خريص",
    "google_maps_url": "https://maps.app.goo.gl/ry3",
    "sim_number": "0551236774",
    "sim_serial": "899660-117003-039667",
    "service_number": "539737955",
    "router_model": "ZTE",
    "operator": "STC",
    "vendor": "STC",
    "status": "active",
    "ping_ms": 17.4,
    "custom_fields": {}
  },
  {
    "id": "pha229",
    "branch_code": "PHA-229",
    "name": "Al Mujtama Leading Pharmacy 229",
    "city": "Makkah",
    "district": "نجم حول",
    "address": "مكة - شارع المنصور - امام فندق مكة",
    "google_maps_url": "https://maps.app.goo.gl/mkc",
    "sim_number": "0555047950",
    "sim_serial": "Closed",
    "service_number": "—",
    "router_model": "Other",
    "operator": "FIBER",
    "vendor": "STC",
    "status": "closed",
    "ping_ms": 0,
    "custom_fields": {}
  }
];

const CANONICAL_SEED_BY_NUM = new Map<string, { branch_code: string; name: string; city: string }>(
  INITIAL_BRANCH_NETWORK_DATA.map((item) => {
    const num = item.branch_code.replace(/^PHA-0*/i, "").toUpperCase();
    return [num, { branch_code: item.branch_code, name: item.name, city: item.city }];
  })
);

/**
 * Normalizes any legacy S0xxx / S0001111111111 seed rows into the unified PHA-xxx
 * pharmacy naming standard while preserving edited SIM, router, ping, and custom fields.
 */
export function normalizeBranchNetworkSeedRecords(records: BranchNetworkRecord[]): BranchNetworkRecord[] {
  return records.map((rec) => {
    const rawCode = String(rec.branch_code || "").trim().toUpperCase();
    let numKey: string | null = null;
    if (rec.id === "s0001" || rawCode === "S0001111111111") {
      numKey = "1";
    } else {
      const m = rawCode.match(/^S0*(\d+[A-Z]?)$/i);
      if (m) numKey = m[1].toUpperCase();
    }
    if (!numKey) return rec;
    const canonical = CANONICAL_SEED_BY_NUM.get(numKey);
    const nextCode = canonical?.branch_code || (numKey === "1" ? "PHA-01" : "PHA-" + numKey);
    const nextName = canonical?.name || "Al Mujtama Leading Pharmacy " + numKey;
    const nextCity = canonical?.city || rec.city;
    return {
      ...rec,
      id: nextCode.toLowerCase().replace(/[^a-z0-9]/g, ""),
      branch_code: nextCode,
      name: nextName,
      city: nextCity,
    };
  });
}

const LOCAL_STORAGE_BRANCH_KEY = "cpm_branch_network_data_v1";
const LOCAL_STORAGE_COLUMNS_KEY = "cpm_custom_columns_v1";

export function loadBranchNetworkData(): BranchNetworkRecord[] {
  if (typeof window === "undefined") return INITIAL_BRANCH_NETWORK_DATA;
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_BRANCH_KEY);
    if (!raw) {
      localStorage.setItem(LOCAL_STORAGE_BRANCH_KEY, JSON.stringify(INITIAL_BRANCH_NETWORK_DATA));
      return INITIAL_BRANCH_NETWORK_DATA;
    }
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      const normalized = normalizeBranchNetworkSeedRecords(parsed);
      localStorage.setItem(LOCAL_STORAGE_BRANCH_KEY, JSON.stringify(normalized));
      return normalized;
    }
    return INITIAL_BRANCH_NETWORK_DATA;
  } catch (e) {
    console.error("Failed to parse branch network data from localStorage:", e);
    return INITIAL_BRANCH_NETWORK_DATA;
  }
}

export function saveBranchNetworkData(data: BranchNetworkRecord[]): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(LOCAL_STORAGE_BRANCH_KEY, JSON.stringify(data));
  } catch (e) {
    console.error("Failed to save branch network data to localStorage:", e);
  }
}

export function loadCustomColumns(): CustomColumnDefinition[] {
  if (typeof window === "undefined") return DEFAULT_CUSTOM_COLUMNS;
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_COLUMNS_KEY);
    if (!raw) {
      localStorage.setItem(LOCAL_STORAGE_COLUMNS_KEY, JSON.stringify(DEFAULT_CUSTOM_COLUMNS));
      return DEFAULT_CUSTOM_COLUMNS;
    }
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      const existingIds = new Set(parsed.map((c: CustomColumnDefinition) => c.id));
      const merged = [...parsed];
      DEFAULT_CUSTOM_COLUMNS.forEach((def) => {
        if (!existingIds.has(def.id)) merged.push(def);
      });
      return merged;
    }
    return DEFAULT_CUSTOM_COLUMNS;
  } catch (e) {
    console.error("Failed to parse custom columns from localStorage:", e);
    return DEFAULT_CUSTOM_COLUMNS;
  }
}

export function saveCustomColumns(columns: CustomColumnDefinition[]): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(LOCAL_STORAGE_COLUMNS_KEY, JSON.stringify(columns));
  } catch (e) {
    console.error("Failed to save custom columns to localStorage:", e);
  }
}
