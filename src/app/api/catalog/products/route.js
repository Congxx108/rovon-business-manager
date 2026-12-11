import {
  createProductsFromUpload,
  normalizeCatalogKey,
  normalizePrice,
  ProductOrderValidationError,
  readProducts,
  reorderProducts,
  resetManualOrder,
  validateProductInput,
} from "@/lib/catalog/productsRepository";
import { authErrorResponse, requireAuthorizedUser } from "@/lib/catalog/auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request) {
  try {
    await requireAuthorizedUser(request);
    const catalogKey = getCatalogKeyFromRequest(request);
    const products = await readProducts(catalogKey);
    return Response.json(products);
  } catch (error) {
    return authErrorResponse(error);
  }
}

export async function POST(request) {
  try {
    await requireAuthorizedUser(request);
  } catch (error) {
    return authErrorResponse(error);
  }

  try {
    const formData = await request.formData();
    const images = formData.getAll("image").filter((file) => file && file.size > 0);
    const prices = formData.getAll("priceRmb").map((price) => normalizePrice(price));
    const categories = formData.getAll("category");
    const catalogKey = normalizeCatalogKey(formData.get("catalogKey"));

    if (images.length === 0) {
      return Response.json({ error: "请至少选择一张产品图片。" }, { status: 400 });
    }

    if (images.length !== prices.length || images.length !== categories.length) {
      return Response.json({ error: "每张图片都需要填写人民币价格和分类。" }, { status: 400 });
    }

    for (let index = 0; index < images.length; index += 1) {
      const validationError = validateProductInput({
        image: images[index],
        priceRmb: prices[index],
        category: categories[index]
      });

      if (validationError) {
        return Response.json({ error: `${validationError} 第 ${index + 1} 行。` }, { status: 400 });
      }
    }

    const createdProducts = await createProductsFromUpload({ images, prices, categories, catalogKey });

    return Response.json(createdProducts, { status: 201 });
  } catch (error) {
    const isTooLarge = /too large|entity too large|body exceeded/i.test(error.message || "");
    return Response.json(
      { error: error.message || "产品上传失败。" },
      { status: error.status || (isTooLarge ? 413 : 500) }
    );
  }
}

export async function PUT(request) {
  try {
    await requireAuthorizedUser(request);
  } catch (error) {
    return authErrorResponse(error);
  }

  const body = await request.json();
  let catalogKey;
  try { catalogKey = normalizeCatalogKey(body.catalogKey); } catch (error) { return Response.json({ error: error.message }, { status: error.status || 400 }); }

  if (body.action === "resetManualOrder") {
    try {
      const products = await resetManualOrder(catalogKey);
      return Response.json(products);
    } catch (error) {
      console.error("Product manual order reset failed.", {
        message: error.message
      });
      return Response.json({ error: "重置产品排序失败，请刷新后重试。" }, { status: 500 });
    }
  }

  if (body.action === "reorder") {
    const ids = Array.isArray(body.ids) ? body.ids.map((id) => String(id ?? "").trim()).filter(Boolean) : [];
    try {
      const products = await reorderProducts(ids, catalogKey);
      return Response.json(products);
    } catch (error) {
      console.error("Product reorder failed.", {
        message: error.message,
        details: error.details,
        receivedCount: ids.length
      });

      if (error instanceof ProductOrderValidationError) {
        return Response.json({ error: "产品排序数据无效，请刷新后重试" }, { status: 400 });
      }

      return Response.json({ error: "产品排序保存失败，请刷新后重试。" }, { status: 500 });
    }
  }

  return Response.json({ error: "Unsupported product action." }, { status: 400 });
}

function getCatalogKeyFromRequest(request) {
  const url = new URL(request.url);
  return normalizeCatalogKey(url.searchParams.get("catalogKey"));
}
