import { withCatalogAuth } from '@/lib/catalog/auth';
import { readFactoryProductById, saveFactoryProduct, deleteFactoryProducts } from '@/lib/catalog/factoryRepository';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

export const PATCH = withCatalogAuth(async (request, context) => {
  const [{ id }, body] = await Promise.all([context.params, request.json()]);
  try {
    if (body.action === 'status' || body.action === 'bestseller' || body.action === 'tags') {
      const previous = await readFactoryProductById(id);
      if (!previous) throw Object.assign(new Error('产品不存在。'), { status: 404 });
      const patch = body.action === 'status'
        ? { listed: body.listed === true }
        : body.action === 'bestseller'
          ? { isBestSeller: body.isBestSeller === true }
          : { tags: body.tags };
      return await saveFactoryProduct({ ...previous, ...patch, updatedAt: body.updatedAt }, id, previous);
    }
    return await saveFactoryProduct(body, id);
  } catch (e) {
    if (/23505|duplicate key/.test(e.message)) throw Object.assign(new Error('货号重复，请核对原款。'), { status: 400 });
    throw e;
  }
});

export const DELETE = withCatalogAuth(
  async (request, context) => {
    const [{ id }, { updatedAt }] = await Promise.all([context.params, request.json()]);
    return deleteFactoryProducts([{ id, updatedAt }]);
  },
  { defaultStatus: 500 }
);
