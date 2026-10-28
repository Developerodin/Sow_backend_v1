import express from 'express';
import {
  saveCategoryPrices,
  updateCategoryPrice,
  updateCategoryPriceByEntryId,
  deleteCategoryPrice,
  bulkDeleteCategoryPricesByEntryIds,
  deleteCategoryPriceByEntryId,
  getAllData,
  getLiveSummary,
  getPriceDifference,
  getMandiHistory,
  getCategoryHistory,
  getHistoryByTimeframe,
  getMandiByCategory,
  saveOrUpdateMandiCategoryPrices,
  getAdminTableData,
  exportAdminTableData,
} from '../../controllers/mandiRates.controller.js';

const router = express.Router();

// Routes
router.post('/', saveCategoryPrices);
router.post('/mandi-prices', saveOrUpdateMandiCategoryPrices);
router.post('/prices/bulk-delete', bulkDeleteCategoryPricesByEntryIds);
router.patch('/prices/:documentId/:priceEntryId', updateCategoryPriceByEntryId);
router.delete('/prices/:documentId/:priceEntryId', deleteCategoryPriceByEntryId);
router.patch('/:mandiId/:category/:subCategory', updateCategoryPrice);
router.delete('/:mandiId/:category/:subCategory', deleteCategoryPrice);
/** Live Rates home screen: optional ?search=, window ?days=, per-line priceDifference (see controller). */
router.get('/live-summary', getLiveSummary);
router.get('/admin-table/export', exportAdminTableData);
router.get('/admin-table', getAdminTableData);
router.get('/', getAllData);
router.get('/difference/:mandiId/:category/:subCategory', getPriceDifference);
router.get('/history/mandi/:mandiId', getMandiHistory);
router.get('/history/category/:mandiId/:category', getCategoryHistory);
router.get('/history/timeframe/:mandiId/:category/:timeframe', getHistoryByTimeframe);
router.get('/mandi/category/:category', getMandiByCategory);

export default router;

/**
 * @swagger
 * tags:
 *   name: MandiRates
 *   description: Mandi Rates management and retrieval
 */

/**
 * @swagger
 * /mandiRates:
 *   post:
 *     summary: Save category prices
 *     description: Save category prices for a Mandi.
 *     tags: [MandiRates]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - mandi
 *               - categoryPrices
 *             properties:
 *               mandi:
 *                 type: string
 *                 description: ID of the Mandi
 *               categoryPrices:
 *                 type: array
 *                 items:
 *                   type: object
 *                   properties:
 *                     category:
 *                       type: string
 *                       description: Category name
 *                     subCategory:
 *                       type: string
 *                       description: Sub-category name
 *                     price:
 *                       type: number
 *                       description: Price of the category
 *                     priceDifference:
 *                       type: number
 *                       description: Price difference from previous rate
 *                     unit:
 *                       type: string
 *                       enum: [Kg, Ton]
 *                       description: Unit of measurement (Kg or Ton)
 *                     time:
 *                       type: string
 *                       description: Time in Indian 12-hour format (e.g., "10:30 AM", "03:45 PM")
 *             example:
 *               mandi: "63b8e5b934e3e3f7d4a1c6f5"
 *               categoryPrices:
 *                 - category: "Vegetables"
 *                   subCategory: "Tomatoes"
 *                   price: 100
 *                   priceDifference: 10
 *                   unit: "Kg"
 *                   time: "10:30 AM"
 *                 - category: "Fruits"
 *                   subCategory: "Apples"
 *                   price: 150
 *                   priceDifference: -5
 *                   unit: "Ton"
 *                   time: "03:45 PM"
 *     responses:
 *       "201":
 *         description: Category prices saved successfully
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/MandiCategoryPrice'
 *       "400":
 *         $ref: '#/components/responses/InvalidInput'
 *       "500":
 *         $ref: '#/components/responses/ServerError'
 *
 *   get:
 *     summary: Get all Mandi rates data
 *     description: |
 *       Retrieve all Mandi rates data for the admin Market Rates table.
 *       Optional `search` filters on the server (mandi name, state, city, category, subCategory).
 *       Omitted or empty `search` returns the full dataset — same behaviour as before search was added.
 *     tags: [MandiRates]
 *     parameters:
 *       - in: query
 *         name: search
 *         schema:
 *           type: string
 *         description: Optional case-insensitive substring filter (admin only; does not apply to live-summary)
 *     responses:
 *       "200":
 *         description: List of all Mandi rates data
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items:
 *                 $ref: '#/components/schemas/MandiCategoryPrice'
 *       "500":
 *         $ref: '#/components/responses/ServerError'
 */

/**
 * @swagger
 * /mandiRates/live-summary:
 *   get:
 *     summary: Live mandi rates summary
 *     description: |
 *       Latest rate document per mandi within an IST calendar-day window.
 *       Optional `search` filters category lines on the server (omitted or empty = no filter).
 *       Chip lists (`statesWithRates`, `categoriesWithRates`, `subCategoriesWithRates`) are derived from the final filtered `rates` (narrowed when search is present).
 *       Each `categoryPrices[]` item includes `priceDifference` vs the immediately previous in-window entry (IST date+time, normalized category/subCategory); first in window is `{ difference: 0, tag: 'Unchanged' }`. Stored DB `priceDifference` is never returned.
 *     tags: [MandiRates]
 *     parameters:
 *       - in: query
 *         name: days
 *         schema:
 *           type: integer
 *           minimum: 1
 *           maximum: 90
 *           default: 3
 *         description: Ignored for live-summary; API always returns the latest 3 IST calendar days including today
 *       - in: query
 *         name: search
 *         schema:
 *           type: string
 *         description: Optional case-insensitive substring on mandi name, state, category, subCategory
 *       - in: query
 *         name: city
 *         schema:
 *           type: string
 *         description: Optional location filter (matches mandi.city or mandi.state). Ignored when search is present. Falls back to all rates if no mandi matches.
 *       - in: query
 *         name: state
 *         schema:
 *           type: string
 *         description: Optional location filter (matches mandi.state or mandi.city). Used with city from the user's address.
 *     responses:
 *       "200":
 *         description: Live summary retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 rates:
 *                   type: array
 *                   items:
 *                     $ref: '#/components/schemas/MandiCategoryPrice'
 *                 statesWithRates:
 *                   type: array
 *                   items:
 *                     type: string
 *                 categoriesWithRates:
 *                   type: array
 *                   items:
 *                     type: string
 *                 subCategoriesWithRates:
 *                   type: array
 *                   items:
 *                     type: string
 *                 window:
 *                   type: object
 *                   properties:
 *                     days:
 *                       type: integer
 *                     from:
 *                       type: string
 *                       format: date-time
 *                     to:
 *                       type: string
 *                       format: date-time
 *                     timezone:
 *                       type: string
 *                     relevance:
 *                       type: string
 *       "500":
 *         $ref: '#/components/responses/ServerError'
 */

/**
 * @swagger
 * /mandiRates/{mandiId}/{category}/{subCategory}:
 *   patch:
 *     summary: Update subcategory price
 *     description: Update the price of a specific subcategory for a specific Mandi.
 *     tags: [MandiRates]
 *     parameters:
 *       - in: path
 *         name: mandiId
 *         required: true
 *         schema:
 *           type: string
 *         description: ID of the Mandi
 *       - in: path
 *         name: category
 *         required: true
 *         schema:
 *           type: string
 *         description: Category name
 *       - in: path
 *         name: subCategory
 *         required: true
 *         schema:
 *           type: string
 *         description: Subcategory name
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               newPrice:
 *                 type: number
 *                 description: Updated price of the category
 *               unit:
 *                 type: string
 *                 enum: [Kg, Ton]
 *                 description: Unit of measurement (Kg or Ton)
 *               time:
 *                 type: string
 *                 description: Time in Indian 12-hour format (e.g., "10:30 AM", "03:45 PM")
 *             example:
 *               newPrice: 120
 *               unit: "Kg"
 *               time: "12:00 PM"
 *     responses:
 *       "200":
 *         description: Category price updated successfully
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/MandiCategoryPrice'
 *       "400":
 *         $ref: '#/components/responses/InvalidInput'
 *       "404":
 *         $ref: '#/components/responses/NotFound'
 *       "500":
 *         $ref: '#/components/responses/ServerError'
 *
 *   delete:
 *     summary: Delete subcategory price
 *     description: Delete the price of a specific subcategory for a specific Mandi.
 *     tags: [MandiRates]
 *     parameters:
 *       - in: path
 *         name: mandiId
 *         required: true
 *         schema:
 *           type: string
 *         description: ID of the Mandi
 *       - in: path
 *         name: category
 *         required: true
 *         schema:
 *           type: string
 *         description: Category name
 *       - in: path
 *         name: subCategory
 *         required: true
 *         schema:
 *           type: string
 *         description: Subcategory name
 *     responses:
 *       "200":
 *         description: Subcategory price deleted successfully
 *       "404":
 *         $ref: '#/components/responses/NotFound'
 *       "500":
 *         $ref: '#/components/responses/ServerError'
 */

/**
 * @swagger
 * /mandiRates/difference/{mandiId}/{category}/{subCategory}:
 *   get:
 *     summary: Get price difference
 *     description: Get the price difference for a specific subcategory in a specific Mandi.
 *     tags: [MandiRates]
 *     parameters:
 *       - in: path
 *         name: mandiId
 *         required: true
 *         schema:
 *           type: string
 *         description: ID of the Mandi
 *       - in: path
 *         name: category
 *         required: true
 *         schema:
 *           type: string
 *         description: Category name
 *       - in: path
 *         name: subCategory
 *         required: true
 *         schema:
 *           type: string
 *         description: Subcategory name
 *     responses:
 *       "200":
 *         description: Price difference retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 priceDifference:
 *                   type: number
 *                   description: Price difference
 *             example:
 *               priceDifference: 20
 *       "404":
 *         $ref: '#/components/responses/NotFound'
 *       "500":
 *         $ref: '#/components/responses/ServerError'
 */

/**
 * @swagger
 * /mandiRates/history/mandi/{mandiId}:
 *   get:
 *     summary: Get Mandi history
 *     description: Get the price history for a specific Mandi.
 *     tags: [MandiRates]
 *     parameters:
 *       - in: path
 *         name: mandiId
 *         required: true
 *         schema:
 *           type: string
 *         description: ID of the Mandi
 *     responses:
 *       "200":
 *         description: Mandi history retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items:
 *                 $ref: '#/components/schemas/MandiCategoryPrice'
 *       "404":
 *         $ref: '#/components/responses/NotFound'
 *       "500":
 *         $ref: '#/components/responses/ServerError'
 */

/**
 * @swagger
 * /mandiRates/history/category/{mandiId}/{category}:
 *   get:
 *     summary: Get category history
 *     description: Get the price history for a category in a specific Mandi.
 *     tags: [MandiRates]
 *     parameters:
 *       - in: path
 *         name: mandiId
 *         required: true
 *         schema:
 *           type: string
 *         description: ID of the Mandi
 *       - in: path
 *         name: category
 *         required: true
 *         schema:
 *           type: string
 *         description: Category name
 *     responses:
 *       "200":
 *         description: Category history retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items:
 *                 $ref: '#/components/schemas/MandiCategoryPrice'
 *       "404":
 *         $ref: '#/components/responses/NotFound'
 *       "500":
 *         $ref: '#/components/responses/ServerError'
 */

/**
 * @swagger
 * /mandiRates/history/timeframe/{mandiId}/{category}/{timeframe}:
 *   get:
 *     summary: Get history by timeframe
 *     description: Get the price history for a category in a specific Mandi within a specified timeframe.
 *     tags: [MandiRates]
 *     parameters:
 *       - in: path
 *         name: mandiId
 *         required: true
 *         schema:
 *           type: string
 *         description: ID of the Mandi
 *       - in: path
 *         name: category
 *         required: true
 *         schema:
 *           type: string
 *         description: Category name
 *       - in: path
 *         name: timeframe
 *         required: true
 *         schema:
 *           type: string
 *         description: Timeframe for the history (e.g., "last_week", "last_month")
 *     responses:
 *       "200":
 *         description: History retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items:
 *                 $ref: '#/components/schemas/MandiCategoryPrice'
 *       "404":
 *         $ref: '#/components/responses/NotFound'
 *       "500":
 *         $ref: '#/components/responses/ServerError'
 */

/**
 * @swagger
 * /mandiRates/mandi/category/{category}:
 *   get:
 *     summary: Get Mandis by category
 *     description: Get a list of Mandis that have a specific category.
 *     tags: [MandiRates]
 *     parameters:
 *       - in: path
 *         name: category
 *         required: true
 *         schema:
 *           type: string
 *         description: Category name
 *     responses:
 *       "200":
 *         description: List of Mandis retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items:
 *                 $ref: '#/components/schemas/Mandi'
 *       "404":
 *         $ref: '#/components/responses/NotFound'
 *       "500":
 *         $ref: '#/components/responses/ServerError'
 */

/**
 * @swagger
 * components:
 *   schemas:
 *     MandiCategoryPrice:
 *       type: object
 *       properties:
 *         id:
 *           type: string
 *           description: Unique identifier for the Mandi category price
 *         mandi:
 *           type: string
 *           description: ID of the Mandi
 *         categoryPrices:
 *           type: array
 *           items:
 *             type: object
 *             properties:
 *               category:
 *                 type: string
 *                 description: Category name
 *               subCategory:
 *                 type: string
 *                 description: Sub-category name
 *               price:
 *                 type: number
 *                 description: Price of the category
 *               priceDifference:
 *                 type: number
 *                 description: Price difference from previous rate
 *               unit:
 *                 type: string
 *                 enum: [Kg, Ton]
 *                 description: Unit of measurement (Kg or Ton)
 *               time:
 *                 type: string
 *                 description: Time in Indian 12-hour format (e.g., "10:30 AM", "03:45 PM")
 *         createdAt:
 *           type: string
 *           format: date-time
 *           description: Timestamp when the rate was created
 *         updatedAt:
 *           type: string
 *           format: date-time
 *           description: Timestamp when the rate was last updated
 *       example:
 *         id: "63b8e5b934e3e3f7d4a1c6f5"
 *         mandi: "63b8e5b934e3e3f7d4a1c6f4"
 *         categoryPrices:
 *           - category: "Vegetables"
 *             subCategory: "Tomatoes"
 *             price: 100
 *             priceDifference: 10
 *             unit: "Kg"
 *             time: "10:30 AM"
 *           - category: "Fruits"
 *             subCategory: "Apples"
 *             price: 150
 *             priceDifference: -5
 *             unit: "Ton"
 *             time: "03:45 PM"
 *         createdAt: "2024-11-22T10:30:00Z"
 *         updatedAt: "2024-11-22T10:30:00Z"
 *
 *     Mandi:
 *       type: object
 *       properties:
 *         id:
 *           type: string
 *           description: Unique identifier for the Mandi
 *         mandiname:
 *           type: string
 *           description: Name of the Mandi
 *         city:
 *           type: string
 *           description: City where the Mandi is located
 *         state:
 *           type: string
 *           description: State where the Mandi is located
 *         categories:
 *           type: array
 *           items:
 *             type: string
 *           description: Categories available in the Mandi
 *         createdAt:
 *           type: string
 *           format: date-time
 *           description: Timestamp when the Mandi was created
 *         updatedAt:
 *           type: string
 *           format: date-time
 *           description: Timestamp when the Mandi was last updated
 *       example:
 *         id: "63b8e5b934e3e3f7d4a1c6f5"
 *         mandiname: "Example Mandi"
 *         city: "Example City"
 *         state: "Example State"
 *         categories: ["Category1", "Category2"]
 *         createdAt: "2024-11-22T10:30:00Z"
 *         updatedAt: "2024-11-22T10:30:00Z"
 *
 *   responses:
 *     InvalidInput:
 *       description: Invalid input
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               message:
 *                 type: string
 *                 example: "Invalid input"
 *     NotFound:
 *       description: Not Found
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               message:
 *                 type: string
 *                 example: "Not Found"
 *     ServerError:
 *       description: Server error
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               message:
 *                 type: string
 *                 example: "Internal server error"
 */
