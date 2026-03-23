"""
Lambda function for seeding sample data into a Redshift cluster via the Data API.
Used as a CDK cr.Provider onEvent handler — return a dict, don't use cfnresponse.
"""
import json
import time
import boto3

redshift_data = boto3.client('redshift-data')

CREATE_CUSTOMERS = """
CREATE TABLE IF NOT EXISTS public.customers (
    customer_id INT,
    name VARCHAR(100),
    email VARCHAR(200),
    created_at TIMESTAMP DEFAULT GETDATE()
);
"""

CREATE_PRODUCTS = """
CREATE TABLE IF NOT EXISTS public.products (
    product_id INT,
    name VARCHAR(200),
    category VARCHAR(100),
    price DECIMAL(10,2)
);
"""

CREATE_SALES = """
CREATE TABLE IF NOT EXISTS public.sales (
    sale_id INT,
    customer_id INT,
    product_id INT,
    quantity INT,
    sale_date DATE,
    amount DECIMAL(10,2)
);
"""

INSERT_CUSTOMERS = """
INSERT INTO public.customers (customer_id, name, email, created_at) VALUES
(1, 'Alice Johnson', 'alice@example.com', '2024-01-15 10:30:00'),
(2, 'Bob Smith', 'bob@example.com', '2024-01-20 14:00:00'),
(3, 'Carol Williams', 'carol@example.com', '2024-02-01 09:15:00'),
(4, 'David Brown', 'david@example.com', '2024-02-10 11:45:00'),
(5, 'Eve Davis', 'eve@example.com', '2024-02-15 16:20:00'),
(6, 'Frank Miller', 'frank@example.com', '2024-03-01 08:00:00'),
(7, 'Grace Wilson', 'grace@example.com', '2024-03-05 13:30:00'),
(8, 'Henry Moore', 'henry@example.com', '2024-03-10 10:00:00'),
(9, 'Iris Taylor', 'iris@example.com', '2024-03-15 15:45:00'),
(10, 'Jack Anderson', 'jack@example.com', '2024-03-20 09:30:00'),
(11, 'Karen Thomas', 'karen@example.com', '2024-04-01 11:00:00'),
(12, 'Leo Jackson', 'leo@example.com', '2024-04-05 14:15:00'),
(13, 'Mia White', 'mia@example.com', '2024-04-10 08:45:00'),
(14, 'Noah Harris', 'noah@example.com', '2024-04-15 16:00:00'),
(15, 'Olivia Martin', 'olivia@example.com', '2024-04-20 10:30:00'),
(16, 'Paul Garcia', 'paul@example.com', '2024-05-01 12:00:00'),
(17, 'Quinn Martinez', 'quinn@example.com', '2024-05-05 09:00:00'),
(18, 'Rachel Robinson', 'rachel@example.com', '2024-05-10 14:30:00'),
(19, 'Sam Clark', 'sam@example.com', '2024-05-15 11:15:00'),
(20, 'Tina Lewis', 'tina@example.com', '2024-05-20 15:00:00');
"""

INSERT_PRODUCTS = """
INSERT INTO public.products (product_id, name, category, price) VALUES
(1, 'Laptop Pro 15', 'Electronics', 1299.99),
(2, 'Wireless Mouse', 'Electronics', 29.99),
(3, 'USB-C Hub', 'Electronics', 49.99),
(4, 'Standing Desk', 'Furniture', 599.00),
(5, 'Ergonomic Chair', 'Furniture', 449.00),
(6, 'Monitor 27 inch', 'Electronics', 399.99),
(7, 'Keyboard Mechanical', 'Electronics', 89.99),
(8, 'Webcam HD', 'Electronics', 69.99),
(9, 'Desk Lamp LED', 'Furniture', 39.99),
(10, 'Notebook Pack', 'Office Supplies', 12.99),
(11, 'Pen Set Premium', 'Office Supplies', 24.99),
(12, 'Headphones Wireless', 'Electronics', 199.99),
(13, 'Mouse Pad XL', 'Office Supplies', 19.99),
(14, 'Cable Organizer', 'Office Supplies', 14.99),
(15, 'Laptop Stand', 'Furniture', 79.99);
"""

INSERT_SALES = """
INSERT INTO public.sales (sale_id, customer_id, product_id, quantity, sale_date, amount) VALUES
(1, 1, 1, 1, '2024-02-01', 1299.99),
(2, 1, 2, 2, '2024-02-01', 59.98),
(3, 2, 4, 1, '2024-02-05', 599.00),
(4, 3, 6, 1, '2024-02-10', 399.99),
(5, 3, 7, 1, '2024-02-10', 89.99),
(6, 4, 1, 1, '2024-02-15', 1299.99),
(7, 5, 5, 1, '2024-02-20', 449.00),
(8, 5, 9, 2, '2024-02-20', 79.98),
(9, 6, 12, 1, '2024-03-01', 199.99),
(10, 6, 3, 1, '2024-03-01', 49.99),
(11, 7, 10, 5, '2024-03-05', 64.95),
(12, 7, 11, 3, '2024-03-05', 74.97),
(13, 8, 2, 1, '2024-03-10', 29.99),
(14, 8, 13, 1, '2024-03-10', 19.99),
(15, 9, 8, 1, '2024-03-15', 69.99),
(16, 9, 14, 2, '2024-03-15', 29.98),
(17, 10, 6, 2, '2024-03-20', 799.98),
(18, 10, 15, 1, '2024-03-20', 79.99),
(19, 11, 1, 1, '2024-04-01', 1299.99),
(20, 11, 7, 1, '2024-04-01', 89.99),
(21, 12, 4, 1, '2024-04-05', 599.00),
(22, 12, 5, 1, '2024-04-05', 449.00),
(23, 13, 12, 2, '2024-04-10', 399.98),
(24, 13, 3, 1, '2024-04-10', 49.99),
(25, 14, 9, 1, '2024-04-15', 39.99),
(26, 14, 10, 10, '2024-04-15', 129.90),
(27, 15, 2, 3, '2024-04-20', 89.97),
(28, 15, 8, 1, '2024-04-20', 69.99),
(29, 16, 1, 1, '2024-05-01', 1299.99),
(30, 16, 6, 1, '2024-05-01', 399.99),
(31, 17, 11, 2, '2024-05-05', 49.98),
(32, 17, 14, 3, '2024-05-05', 44.97),
(33, 18, 5, 1, '2024-05-10', 449.00),
(34, 18, 15, 1, '2024-05-10', 79.99),
(35, 19, 7, 1, '2024-05-15', 89.99),
(36, 19, 13, 2, '2024-05-15', 39.98),
(37, 20, 4, 1, '2024-05-20', 599.00),
(38, 20, 12, 1, '2024-05-20', 199.99),
(39, 1, 3, 2, '2024-05-25', 99.98),
(40, 2, 8, 1, '2024-05-25', 69.99),
(41, 3, 10, 3, '2024-05-28', 38.97),
(42, 4, 15, 1, '2024-05-28', 79.99),
(43, 5, 6, 1, '2024-06-01', 399.99),
(44, 6, 2, 2, '2024-06-01', 59.98),
(45, 7, 1, 1, '2024-06-05', 1299.99),
(46, 8, 5, 1, '2024-06-05', 449.00),
(47, 9, 11, 4, '2024-06-10', 99.96),
(48, 10, 9, 1, '2024-06-10', 39.99),
(49, 11, 14, 1, '2024-06-15', 14.99),
(50, 12, 7, 1, '2024-06-15', 89.99);
"""

STATEMENTS = [
    ("Create customers table", CREATE_CUSTOMERS),
    ("Create products table", CREATE_PRODUCTS),
    ("Create sales table", CREATE_SALES),
    ("Insert customers", INSERT_CUSTOMERS),
    ("Insert products", INSERT_PRODUCTS),
    ("Insert sales", INSERT_SALES),
]


def wait_for_statement(statement_id, description, timeout=120):
    """Poll describe_statement until the statement finishes or times out."""
    elapsed = 0
    interval = 3
    while elapsed < timeout:
        resp = redshift_data.describe_statement(Id=statement_id)
        status = resp['Status']
        print(f"  [{description}] Status: {status} (elapsed {elapsed}s)")
        if status == 'FINISHED':
            return
        if status == 'FAILED':
            error = resp.get('Error', 'Unknown error')
            raise RuntimeError(f"Statement '{description}' failed: {error}")
        if status == 'ABORTED':
            raise RuntimeError(f"Statement '{description}' was aborted")
        time.sleep(interval)
        elapsed += interval
    raise RuntimeError(f"Statement '{description}' timed out after {timeout}s")


def handler(event, context):
    """CDK cr.Provider onEvent handler for seeding Redshift data.

    Returns a dict — the Provider framework handles CloudFormation responses.
    Raise an exception to signal failure.
    """
    print(f"Event: {json.dumps(event)}")
    request_type = event.get('RequestType', '')

    # Only seed data on Create; skip on Update/Delete
    if request_type != 'Create':
        print(f"RequestType is '{request_type}', skipping data seeding.")
        return {'Message': f'No action needed for {request_type}'}

    cluster_id = event['ResourceProperties']['ClusterIdentifier']
    database = event['ResourceProperties']['DatabaseName']
    db_user = event['ResourceProperties']['DbUser']

    for description, sql in STATEMENTS:
        print(f"Executing: {description}")
        resp = redshift_data.execute_statement(
            ClusterIdentifier=cluster_id,
            Database=database,
            DbUser=db_user,
            Sql=sql,
        )
        statement_id = resp['Id']
        print(f"  Statement ID: {statement_id}")
        wait_for_statement(statement_id, description)
        print(f"  Completed: {description}")

    print("All statements executed successfully.")
    return {'Message': 'Sample data seeded successfully'}
