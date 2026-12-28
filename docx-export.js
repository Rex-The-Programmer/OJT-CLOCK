(() => {
  function zip(files) {
    const table = [...Array(256)].map((_, n) => {
      for (let k = 0; k < 8; k++)
        n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
      return n >>> 0;
    });
    const crc = (bytes) => {
      let value = ~0;
      for (const byte of bytes)
        value = table[(value ^ byte) & 255] ^ (value >>> 8);
      return ~value >>> 0;
    };
    const le = (...fields) =>
      new Uint8Array(
        fields.flatMap(([value, size]) =>
          [...Array(size)].map((_, i) => (value >>> (8 * i)) & 255),
        ),
      );
    const output = [],
      directory = [];
    let offset = 0;
    for (const [name, body] of files) {
      const nameBytes = new TextEncoder().encode(name),
        bodyBytes =
          typeof body === "string" ? new TextEncoder().encode(body) : body;
      const meta = [
        [20, 2],
        [0, 2],
        [0, 2],
        [0, 2],
        [33, 2],
        [crc(bodyBytes), 4],
        [bodyBytes.length, 4],
        [bodyBytes.length, 4],
        [nameBytes.length, 2],
        [0, 2],
      ];
      output.push(le([0x04034b50, 4], ...meta), nameBytes, bodyBytes);
      directory.push(
        le(
          [0x02014b50, 4],
          [20, 2],
          ...meta,
          [0, 2],
          [0, 2],
          [0, 2],
          [0, 4],
          [offset, 4],
        ),
        nameBytes,
      );
      offset += 30 + nameBytes.length + bodyBytes.length;
    }
    const directorySize = directory.reduce((sum, item) => sum + item.length, 0);
    return new Blob(
      [
        ...output,
        ...directory,
        le(
          [0x06054b50, 4],
          [0, 2],
          [0, 2],
          [files.length, 2],
          [files.length, 2],
          [directorySize, 4],
          [offset, 4],
          [0, 2],
        ),
      ],
      {
        type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      },
    );
  }

  window.OjtDocxExport = function ({
    days,
    label,
    tasksOf,
    textFor,
    media,
    photoCaption,
    week,
    monday,
  }) {
    const all = (week ? days().filter((date) => monday(date) === week) : days()),
      pics = [],
      ns = "http://schemas.openxmlformats.org/";
    const escapeXml = (value) =>
      String(value)
        .replace(/[\x00-\x08\x0b-\x1f]/g, "")
        .replace(
          /[&<>"]/g,
          (character) =>
            ({
              "&": "&amp;",
              "<": "&lt;",
              ">": "&gt;",
              '"': "&quot;",
            })[character],
        );
    const para = (value, style) =>
      `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ""}<w:r><w:t xml:space="preserve">${escapeXml(value)}</w:t></w:r></w:p>`;
    const image = (photo) => {
      pics.push(photo);
      const number = pics.length,
        scale = Math.min(4572000 / photo.w, 3657600 / photo.h),
        cx = Math.round(photo.w * scale),
        cy = Math.round(photo.h * scale);
      return `<w:p><w:r><w:drawing><wp:inline><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${number}" name="Photo ${number}"/><a:graphic><a:graphicData uri="${ns}drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${number}" name="photo${number}.jpg"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="img${number}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
    };
    let body = para("OJT Documentation", "Title");
    for (const date of all) {
      body += para(label(date, all), "Heading1");
      const tasks = tasksOf(date),
        description = textFor(date);
      if (tasks.length)
        body += para(
          "Activities: " +
            tasks
              .map((task) => (task === "QA Testing" ? "QA / Testing" : task))
              .join(", "),
        );
      if (description) body += para(description);
      media
        .filter((item) => item.kind === "photo" && item.date === date)
        .forEach((item) => (body += image(item) + para(photoCaption(date))));
    }
    const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
    const style = (id, name, size) =>
      `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:pPr><w:spacing w:before="240" w:after="120"/></w:pPr><w:rPr><w:b/><w:sz w:val="${size}"/></w:rPr></w:style>`;
    const relationship = (id, type, target) =>
      `<Relationship Id="${id}" Type="${ns}officeDocument/2006/relationships/${type}" Target="${target}"/>`;
    const rels = (items) =>
      `${head}<Relationships xmlns="${ns}package/2006/relationships">${items}</Relationships>`;
    const main =
      "application/vnd.openxmlformats-officedocument.wordprocessingml.";
    return zip([
      [
        "[Content_Types].xml",
        `${head}<Types xmlns="${ns}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="${main}document.main+xml"/><Override PartName="/word/styles.xml" ContentType="${main}styles+xml"/></Types>`,
      ],
      [
        "_rels/.rels",
        rels(relationship("r1", "officeDocument", "word/document.xml")),
      ],
      [
        "word/_rels/document.xml.rels",
        rels(
          relationship("st", "styles", "styles.xml") +
            pics
              .map((_, i) =>
                relationship("img" + (i + 1), "image", `media/photo${i + 1}.jpg`),
              )
              .join(""),
        ),
      ],
      [
        "word/styles.xml",
        `${head}<w:styles xmlns:w="${ns}wordprocessingml/2006/main">${style("Title", "Title", 40)}${style("Heading1", "heading 1", 28)}</w:styles>`,
      ],
      [
        "word/document.xml",
        `${head}<w:document xmlns:w="${ns}wordprocessingml/2006/main" xmlns:r="${ns}officeDocument/2006/relationships" xmlns:wp="${ns}drawingml/2006/wordprocessingDrawing" xmlns:a="${ns}drawingml/2006/main" xmlns:pic="${ns}drawingml/2006/picture"><w:body>${body}</w:body></w:document>`,
      ],
      ...pics.map((photo, i) => [
        `word/media/photo${i + 1}.jpg`,
        Uint8Array.from(atob(photo.data.split(",")[1]), (character) =>
          character.charCodeAt(0),
        ),
      ]),
    ]);
  };
})();
