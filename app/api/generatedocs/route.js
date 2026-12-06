import { NextResponse } from 'next/server'
import PizZip from 'pizzip'
import Docxtemplater from 'docxtemplater'
import JSZip from 'jszip'
import fs from 'fs'
import path from 'path'
import { requireUser } from '../../../lib/auth'

/** Token nhóm THACĐ — thi hành án hình sự tại cộng đồng (đang chấp hành án). */
const THACD_KEYS = [
  'TOIDANH', 'HINHPHATCHINH', 'THOIHAN', 'THOIHANCHAPHANH',
  'NGAYCHAPHANH', 'THANGCHAPHANH', 'NAMCHAPHANH',
  'SOBANAN', 'NGAYBANAN', 'THANGBANAN', 'NAMBANAN', 'TANDBANAN',
  'SOQDTHA', 'NGAYQDTHA', 'THANGQDTHA', 'NAMQDTHA', 'TANDQDTHA',
  'NOIDUNGCHAPHANH',
]

/**
 * Token nhóm THNCĐ — tái hòa nhập cộng đồng (đã chấp hành xong án).
 * Giới hạn ở mục 16 và 17 của Phiếu thông tin M165; các mục còn lại của phiếu
 * giữ nguyên dấu chấm trong biểu mẫu để điền tay.
 */
const THNCD_KEYS = [
  'NGAYCHXAPT', 'THANGCHXAPT', 'NAMCHXAPT',
  'SOCHUNGNHAN', 'NGAYCHUNGNHAN', 'THANGCHUNGNHAN', 'NAMCHUNGNHAN',
  'NOICAPGIAY', 'NGHIAVUDANSU',
]

/**
 * Khai đủ mọi key của một nhóm token, kể cả khi nhóm đó không được bật.
 * Thiếu key thì docxtemplater in ra chữ "undefined" giữa văn bản — lỗi rất khó
 * phát hiện khi đã in ra giấy. Không bật nhóm thì mọi key nhận chuỗi rỗng.
 */
function groupFields(keys, values) {
  return Object.fromEntries(keys.map(k => [k, (values && values[k]) || '']))
}

function processDocxTemplate(templateBuffer, dataDict) {
  const zip = new PizZip(templateBuffer)
  const doc = new Docxtemplater(zip, {
    paragraphLoop: true,
    linebreaks: true,
    // Token nào không có dữ liệu thì để trống, tránh in ra chữ "undefined".
    nullGetter: () => '',
  })
  doc.render(dataDict)
  return doc.getZip().generate({ type: 'nodebuffer', compression: 'DEFLATE' })
}

// Lấy tất cả file .docx/.doc trong folder và subfolder, bỏ qua file tạm ~$
function getAllTemplateFiles(dir, baseDir = dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true })
  let files = []
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      files = files.concat(getAllTemplateFiles(fullPath, baseDir))
    } else if (
      (entry.name.endsWith('.docx') || entry.name.endsWith('.doc')) &&
      !entry.name.startsWith('~$') // Bỏ qua file tạm của Word
    ) {
      files.push({
        fullPath,
        relativePath: path.relative(baseDir, fullPath)
      })
    }
  }
  return files
}

export async function POST(req) {
  // Chặn truy cập chưa đăng nhập. Route dùng khóa service-role nên bỏ qua
  // Row Level Security — đây là chỗ duy nhất kiểm soát quyền.
  const { response: chuaDangNhap } = await requireUser()
  if (chuaDangNhap) return chuaDangNhap


  try {
    const body = await req.json()
    const {
      cccd,
      tenkhac,
      noisinh,
      tdhv,
      nghenghiep,
      quequan,
      noioSameAsThuongtru,
      noiohientai,
      ngaycap,
      thangcap,
      namcap,
      noicap,
      sdt,
      noilamviec,

      // Nhóm THACĐ — thi hành án hình sự tại cộng đồng
      thacd,
      toidanh,
      hinhphatchinh,
      thoihan,
      thoihanchaphanh,
      ngaychaphanh, thangchaphanh, namchaphanh,
      sobanan, ngaybanan, thangbanan, nambanan, tandbanan,
      soqdtha, ngayqdtha, thangqdtha, namqdtha, tandqdtha,
      noidungchaphanh,

      // Nhóm THNCĐ — tái hòa nhập cộng đồng
      thncd,
      ngaychxapt, thangchxapt, namchxapt,
      sochungnhan, ngaychungnhan, thangchungnhan, namchungnhan,
      noicapgiay,
      nghiavudansu,
    } = body

    if (!cccd?.trim()) {
      return NextResponse.json({ error: 'Thiếu số CCCD' }, { status: 400 })
    }

    // Lấy thông tin nhân thân từ form, KHÔNG tra lại bảng population.
    // Form đã được /api/lookup điền sẵn (từ CSDL, hoặc từ QR nếu người ngoài
    // địa bàn) và người dùng có thể sửa/điền thêm — tra lại DB bằng .single()
    // vừa bỏ mất phần sửa tay, vừa lỗi "JSON object requested, multiple (or no)
    // rows returned" với người không có trong CSDL.
    const HOTEN = (body.hoten || '').trim()
    if (!HOTEN) {
      return NextResponse.json({ error: 'Chưa có Họ tên — vui lòng điền trước khi tạo hồ sơ' }, { status: 400 })
    }

    const NOITHTRU = (body.noithtru || '').trim()
    const NOIOHIENTAI = noioSameAsThuongtru
      ? NOITHTRU
      : (noiohientai || '')

    const dataDict = {
      HOTEN,
      TENKHAC:    tenkhac    || '',
      NGAYSINH:   body.ngaysinh  || '',
      THANGSINH:  body.thangsinh || '',
      NAMSINH:    body.namsinh   || '',
      GIOITINH:   body.gioitinh  || '',
      CCCD:       cccd.trim(),
      NOITHTRU,
      NOIOHIENTAI,
      TENCHA:     body.tencha  || '',
      TENME:      body.tenme   || '',
      DANTOC:     body.dantoc  || '',
      TONGIAO:    body.tongiao || '',
      NOISINH:    noisinh    || '',
      TRINHDO:    tdhv       || '',
      NGHENGHIEP: nghenghiep || '',
      QUEQUAN:    quequan    || '',
      NGAYCAP:    ngaycap    || '',
      THANGCAP:   thangcap   || '',
      NAMCAP:     namcap     || '',
      NOICAP:     noicap     || '',
      SDT:        sdt        || '',
      NOILAMVIEC:noilamviec|| '',

      // Nhóm THACĐ. Các key luôn có mặt kể cả khi không tích ô.
      ...groupFields(THACD_KEYS, thacd && {
        TOIDANH: toidanh,
        HINHPHATCHINH: hinhphatchinh,
        THOIHAN: thoihan,
        THOIHANCHAPHANH: thoihanchaphanh,
        NGAYCHAPHANH: ngaychaphanh,
        THANGCHAPHANH: thangchaphanh,
        NAMCHAPHANH: namchaphanh,
        SOBANAN: sobanan,
        NGAYBANAN: ngaybanan,
        THANGBANAN: thangbanan,
        NAMBANAN: nambanan,
        TANDBANAN: tandbanan,
        SOQDTHA: soqdtha,
        NGAYQDTHA: ngayqdtha,
        THANGQDTHA: thangqdtha,
        NAMQDTHA: namqdtha,
        TANDQDTHA: tandqdtha,
        NOIDUNGCHAPHANH: noidungchaphanh,
      }),

      // Nhóm THNCĐ.
      ...groupFields(THNCD_KEYS, thncd && {
        NGAYCHXAPT: ngaychxapt,
        THANGCHXAPT: thangchxapt,
        NAMCHXAPT: namchxapt,
        SOCHUNGNHAN: sochungnhan,
        NGAYCHUNGNHAN: ngaychungnhan,
        THANGCHUNGNHAN: thangchungnhan,
        NAMCHUNGNHAN: namchungnhan,
        NOICAPGIAY: noicapgiay,
        NGHIAVUDANSU: nghiavudansu,
      }),
    }

    const templatesDir = path.join(process.cwd(), 'public', 'templates')

    if (!fs.existsSync(templatesDir)) {
      return NextResponse.json({ error: 'Không tìm thấy thư mục templates' }, { status: 500 })
    }

    const templateFiles = getAllTemplateFiles(templatesDir)

    if (templateFiles.length === 0) {
      return NextResponse.json({ error: 'Không có file template nào trong thư mục templates' }, { status: 500 })
    }

    const outputZip = new JSZip()

    for (const { fullPath, relativePath } of templateFiles) {
      const templateBuffer = fs.readFileSync(fullPath)
      try {
        const outputBuffer = processDocxTemplate(templateBuffer, dataDict)
        const outputName = relativePath
          .replace(/ PY\.docx$/, '.docx')
          .replace(/ PY\.doc$/, '.docx')
          .replace(/\.doc$/, '.docx')
        outputZip.file(outputName, outputBuffer)
      } catch (templateErr) {
        console.error(`Lỗi xử lý template ${relativePath}:`, templateErr)
      }
    }

    const zipBuffer = await outputZip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })

    return new NextResponse(zipBuffer, {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent('ho-so-' + HOTEN.replace(/\s+/g, '-') + '.zip')}`,
      },
    })
  } catch (err) {
    console.error('Generate docs error:', err)
    return NextResponse.json({ error: err.message || 'Lỗi không xác định' }, { status: 500 })
  }
}