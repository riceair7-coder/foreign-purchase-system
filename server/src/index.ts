import path from 'path';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import dotenv from 'dotenv';
import { errorHandler } from './middleware/errorHandler';
import authRoutes from './routes/auth';
import itemRoutes from './routes/items';
import supplierRoutes from './routes/suppliers';
import inventoryRoutes from './routes/inventory';
import orderRoutes from './routes/orders';
import dashboardRoutes from './routes/dashboard';
import documentRoutes from './routes/documents';
import remittanceRoutes from './routes/remittances';
import clearanceRoutes from './routes/clearances';
import receiptRoutes from './routes/receipts';
import costSummaryRoutes from './routes/costSummaries';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3001;

// Middleware
app.use(helmet());
app.use(cors({ origin: process.env.CLIENT_URL || 'http://localhost:5173' }));
app.use(morgan('dev'));
app.use(express.json());

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/items', itemRoutes);
app.use('/api/suppliers', supplierRoutes);
app.use('/api/inventory', inventoryRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/documents', documentRoutes);
app.use('/api/remittances', remittanceRoutes);
app.use('/api/clearances', clearanceRoutes);
app.use('/api/receipts', receiptRoutes);
app.use('/api/cost-summaries', costSummaryRoutes);

// Serve static client files in production
if (process.env.NODE_ENV === 'production') {
  app.use(express.static(path.join(__dirname, '../', 'public')));
  app.get('{*path}', (_req, res) => {
    res.sendFile(path.join(__dirname, '../', 'public', 'index.html'));
  });
}

// Error handler
app.use(errorHandler);

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});

export default app;
